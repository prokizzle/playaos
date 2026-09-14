# 069. Queue-worker cron auth: Vault secrets, loud failure on missing config

**Status:** Accepted

**Date:** 2026-08-03

## Context

No pgmq queue was ever consumed in production. Every `pg_cron` worker tick from
2026-03-28 to 2026-08-03 (702,273 failed or no-op runs) did nothing, because the
`app.settings.supabase_url` / `app.settings.service_role_key` GUCs the workers read were
never configured on the hosted database. The March queue migration's comment — *"On
Supabase hosted, these are typically pre-configured"* — was a guess, and wrong.

Three compounding failures made this invisible:

1. **The GUCs were never set.** Every `current_setting()` call errored.
2. **The June fix (`20260614172623_fix_pgmq_cron_missing_ok.sql`) silenced the alarm
   instead of fixing the cause.** It rewrote 8 of 10 worker jobs to read the GUCs with
   `missing_ok = true` and *return silently* when unset. From then on `cron.job_run_details`
   said `succeeded` every minute. The two jobs it missed (`process-document-signing`,
   `process-ses-events`) kept erroring loudly — the only honest signal left.
3. **The Edge Function's expected key drifted.** `process-queue` compared
   `Authorization` against `SUPABASE_SERVICE_ROLE_KEY`, a *reserved* secret name whose
   value on a new-API-keys project is platform-managed and not the legacy JWT — so even a
   correctly-authenticated cron call 401'd. Reserved names can be neither set nor read
   back (`supabase secrets set` refuses the `SUPABASE_` prefix).

Discovered while checking why `bm_camps` / `bm_art` / `bm_events` were empty (PLA-989/992
shipped the ingest but nothing consumed its queue). Also stuck: 11 emails enqueued
2026-07-15, never sent (archived to `a_playaos_email_queue` during recovery rather than
delivered 19 days late).

Current Supabase guidance (researched 2026-08-03): store cron credentials in **Vault**
(`vault.decrypted_secrets`), not database GUCs; `ALTER DATABASE … SET app.settings.*` is
superseded. Legacy `anon`/`service_role` JWTs are deprecated end of 2026; the replacement
`sb_secret_…` keys are non-JWT and pair with `verify_jwt = false` plus in-function
validation.

## Decision

### 1. `_invoke_queue_worker` reads Vault, not GUCs

Two Vault rows per environment: `project_url` and `queue_worker_key`. Secrets are created
operationally (never in a tracked migration); Vault denies `anon`/`authenticated` at
schema and table level, unlike `pg_db_role_setting`, which `anon` can read.

### 2. Missing configuration RAISEs — never a silent no-op

The June pattern (quiet `RETURN` on unset config) is exactly the guard-that-quietly-no-ops
CLAUDE.md bans for the RLS hook: it reads as coverage and is worse than none. An
unconfigured environment now fails every tick in `cron.job_run_details` until someone
configures it. `process-document-signing` is folded into the helper.
`process-ses-events` — the other job the June reschedule skipped, whose target
function had also never been deployed — is now deployed with the same
`QUEUE_WORKER_KEY` gate and rescheduled onto its own Vault-backed invoker,
`_invoke_ses_events()` (separate endpoint, empty body — not a `_invoke_queue_worker`
call). It answers 200 with `SES_EVENTS_SQS_URL unset` until that pipeline is
configured, which is a graceful no-op, not a silent one: the state is in the
response body in `net._http_response`.

### 3. `process-queue` compares against a custom-named secret, `QUEUE_WORKER_KEY`

Custom-named so it can actually be set, read back (digest), and rotated — none of which
is possible for the reserved `SUPABASE_SERVICE_ROLE_KEY`. A fallback to
`SUPABASE_SERVICE_ROLE_KEY` keeps `supabase functions serve` working locally. Phase 1
keeps `verify_jwt = true` and sends the current legacy `service_role` JWT (which the
gateway can verify) as the shared value; a follow-up phase moves to an `apikey`-carried
opaque secret with `verify_jwt = false` plus the in-function check, removing the
legacy-JWT dependency before its end-of-2026 retirement.

### 4. Edge Functions deploy from CI is a known gap

The deployed `process-queue` was v6 (June 10): the Supabase GitHub integration
auto-applies `supabase/migrations/`, **not** Edge Functions. The bm_sync consumer merged
in #1616/#1656 had never been deployed. Deploys are manual
(`supabase functions deploy process-queue`) until a CI step exists.

## Alternatives considered

| Option | Rejected because |
| --- | --- |
| Set the `app.settings.*` GUCs as documented in the March migration | Superseded pattern; key readable via `pg_db_role_setting` by `anon`; still silently no-ops on the next unconfigured environment |
| Keep silent-skip, add external monitoring | Monitoring an intentional no-op is strictly worse than the no-op failing; four months proved nobody watches a green dashboard |
| Jump straight to `sb_secret_` + `verify_jwt = false` in one step | Auth-model change to a privileged endpoint during an outage fix; a broken check reads as "still broken" instead of "newly exposed". Done as a stacked follow-up |
| `withSupabase({ auth: 'secret:<name>' })` wrapper | Requires rewriting the function onto `@supabase/server`; worth doing when the function is next reworked, not as part of a restore |

## Consequences

- A fresh environment fails queue crons loudly until `project_url` +
  `queue_worker_key` exist in Vault. This is deliberate: the alternative was four
  silent months. Precision matters here: the RAISE covers *missing Vault config
  and pg_net refusal* — it cannot see the Edge Function's response, because
  pg_net is asynchronous. A missing or mismatched `QUEUE_WORKER_KEY` Edge secret
  therefore surfaces as 401 rows in `net._http_response` (and stalled queue
  depth), not as cron failures.
- Rotating the legacy JWT now has two dependents (Vault row + Edge secret) until the
  follow-up phase decouples from it entirely.
- `net._http_response` carries delivery status; a non-null `request_id` from
  `net.http_post` proves enqueueing only. End-to-end health for BM sync remains
  `cron_bm_sync_alerts` (ADR/PLA-993), which correctly raised `never_run` hourly
  throughout the outage — into a log nobody read. Surfacing those alerts somewhere
  humans look is open work.

## Related

- [ADR-089: Scheduled jobs that need Node run on services/api, invoked by pg_cron](089-node-scheduled-jobs-invoked-by-pg-cron.md) — applies this Vault-backed, loud-failure invoker to a `services/api` route
