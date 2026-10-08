# Scheduled jobs developer guide

PlayaOS scheduled work is owned by `pg_cron`. Jobs that need TypeScript,
workspace packages, per-camp providers, AI calls, or vendor API credentials run
through the Node scheduled-job path introduced by ADR-089.

Use this guide when adding, arming, or diagnosing `POST /api/internal/jobs/:job`
handlers. For the full decision and Waffles mapping, read
[ADR-089](../decisions/089-node-scheduled-jobs-invoked-by-pg-cron.md).

## Source map

| Concern | Source |
|---------|--------|
| Decision record | `docs/decisions/089-node-scheduled-jobs-invoked-by-pg-cron.md` |
| Context Mesh index | `context/decisions/031-node-scheduled-jobs-via-api.md` |
| Base SQL path, run ledger, invoker | `supabase/migrations/20260914030000_pla1185_scheduled_job_path.sql` |
| Soft-dispatched alert jobs | `supabase/migrations/20260917030000_pla1218_cron_alerts_dispatch.sql` |
| API route | `services/api/src/routes/internal/jobs.ts` |
| Next route segment with `maxDuration` | `services/api/app/api/internal/jobs/[job]/route.ts` |
| Auth middleware | `services/api/src/middleware/scheduled-job-key.ts` |
| Job registry | `services/api/src/jobs/registry.ts` |
| Alert helpers | `packages/portal-data/src/ops/cron-alerts.ts` |
| Contract tests | `services/api/src/routes/internal/jobs.test.ts`, `services/api/src/jobs/registry.test.ts` |

## Architecture

```text
pg_cron
  -> public.cron_<job>() readiness gate, when the job has one
  -> public._invoke_scheduled_job('<job>')
  -> pg_net POST https://<api_base_url>/api/internal/jobs/<job>
  -> scheduledJobKey() checks Authorization: Bearer <scheduled_jobs_key>
  -> services/api scheduledJobs registry
  -> portal-data job logic
  -> scheduled_job_runs ledger
```

This is an execution target, not a new scheduler. Do not add Vercel Cron,
`services/workers`, portal `/api/cron/*` routes, or another queue just to run a
Node scheduled job. Schedules still live in `cron.job`, and each job is armed by
a reviewed migration.

`/api/internal/jobs/*` is machine-only. It is mounted outside `/api/v1`, excluded
from OpenAPI and the SDK, and guarded before job lookup so unauthenticated
callers cannot enumerate job names.

## Registered Node jobs

| Registry key | SQL invoker | Current schedule state | Notes |
|--------------|-------------|------------------------|-------|
| `ping` | none | Manual probe only | No-op for proving key, routing, pg_net, and ledger wiring. Must never send anything. |
| `email-retry` | `cron_email_retry()` | Function exists; no schedule in current migrations | SQL readiness gate posts only when due or abandoned `email_retries` rows exist. |
| `givebutter-reconciliation` | `cron_givebutter_reconciliation()` | Function exists; unarmed | Settles delayed payments, enqueues refunds, and records once-only alerts. |
| `givebutter-webhook-activities` | `cron_givebutter_webhook_activities()` | Function exists; unarmed | Imports failed Givebutter deliveries; do not arm before the replay routing fix noted in the migration. |
| `member-reminders` | `cron_member_reminders()` | Function exists; unarmed | Per-camp, per-type weekly reminders with a weekly send ledger. |
| `kitchen-briefing` | `cron_kitchen_briefing()` | Function exists; unarmed | Per-camp opt-in briefing; claims ledger before the AI call. |
| `application-audit` | `cron_application_audit()` | Existing pg_cron schedule; Node dispatch only when Vault is armed | SQL warnings remain; Node sends admin digest emails. |
| `webhook-alerts` | `cron_webhook_alerts()` | Existing pg_cron schedule; Node dispatch only when Vault is armed | SQL warnings remain; Node emits one Sentry warning per camp and provider bucket. |
| `scheduled-job-alerts` | `cron_scheduled_job_alerts()` | Hourly schedule exists | SQL warnings remain; Node emits Sentry warnings for ledger failures and orphaned runs when Vault is armed. |
| `google-token-health` | `cron_google_token_health()` | Function exists; unarmed | Refreshes admin Google Calendar tokens expiring within 48h; emails the owner on failure or for 48h–7d warnings (PLA-1216). |
| `profile-photo-sweep` | `cron_profile_photo_sweep()` | Function exists; unarmed | Deletes profile-photo objects no `profiles.profile_photo_path` references — abandoned presigned uploads (PLA-1277). Runs on the Node path because deletion needs the Storage API. |
| `givebutter-catalog-sync` | `cron_givebutter_catalog_sync()` | Function exists; unarmed (arm at `0 3 * * *`) | Refreshes each camp's cached Givebutter campaign/item catalog (Waffles cutover). Arm before the Waffles flip, or run "Sync catalog" by hand. |
| `givebutter-tier-drift-check` | `cron_givebutter_tier_drift_check()` | Function exists; unarmed (arm at `0 13 * * *`) | One Sentry warning per camp and drift kind when the Base Dues tier points at an inactive or missing campaign/item, or the catalog is over 48h stale. |

The registry key must match `^[a-z][a-z0-9-]{1,62}$`; SQL, the ledger check, and
`services/api/src/jobs/registry.test.ts` all enforce that shape.

## Credentials and arming

The Node path uses a dedicated key pair, separate from the Edge queue worker:

| Location | Name | Constraint |
|----------|------|------------|
| Supabase Vault | `api_base_url` | Trimmed, must be `https://...`; used as the base for `/api/internal/jobs/:job`. |
| Supabase Vault | `scheduled_jobs_key` | Trimmed; sent as `Authorization: Bearer ...` by `_invoke_scheduled_job()`. |
| `playa-os-api` environment | `SCHEDULED_JOBS_KEY` | Must match the Vault key and be at least 32 characters; shorter values behave as unset. |

Before arming a job:

1. Deploy `services/api` with `SCHEDULED_JOBS_KEY`.
2. Store the same key and the API base URL in Supabase Vault.
3. Run `select public._invoke_scheduled_job('ping');` from a privileged SQL
   session.
4. Confirm a `scheduled_job_runs` row is written for `ping`.
5. Check API logs for `event: "scheduled_job_run"` and status `success`.
6. Add the job's `cron.schedule(...)` in a migration only after the probe works.

`pg_net` is fire-and-forget. A successful `cron.job_run_details` row only proves
Postgres queued the HTTP request. The handler outcome is in
`scheduled_job_runs`, API logs, and Sentry; transport errors can also appear in
`net._http_response`.

## Adding a Node scheduled job

1. Confirm the job actually needs Node: portal-data logic, per-camp provider
   email, AI SDK work, or a vendor credential that SQL/Edge cannot resolve.
2. Add the portal-data function first. For per-camp jobs, iterate camps one at a
   time, derive the active camp year from data, and keep every query scoped by
   `orgId`.
3. Register the job in `services/api/src/jobs/registry.ts` with:
   - `budgetMs`: when to stop starting new work.
   - `maxOverrunMs`: how long the last started unit can run after the budget.
   - `run({ deadlineAt })`: returns `success` or `partial` plus JSON-safe stats.
4. Keep `budgetMs + maxOverrunMs + 10_000 <= 60_000`; the route test enforces
   this against the Next segment's `maxDuration`.
5. Add a SQL `cron_<job>()` function that calls `_invoke_scheduled_job('<job>')`.
   Include a readiness gate only when it can fail open; a broken probe must not
   silently skip real work.
6. Ship the function unarmed unless the PR explicitly completes all arming
   prerequisites.
7. Add or update tests:
   - `services/api/src/jobs/registry.test.ts` for registry wiring and partial
     status rules.
   - `services/api/src/routes/internal/jobs.test.ts` when route, lease, or
     timeout contracts change.
   - Domain tests next to the portal-data job logic.

Do not log one Sentry event per row when infrastructure is down. For transient
database failures (`57014`, `PGRST002`, connection drops), abort the job and let
the scheduled-job handler record one failed run.

## Observability

Every route invocation attempts to write a `scheduled_job_runs` row:

| Status | Meaning |
|--------|---------|
| `running` | Lease is held. A second invocation returns `{ status: "skipped", reason: "already_running" }`. |
| `success` | Job finished cleanly. |
| `partial` | Job ran but left work or warnings that should be revisited, such as deadline pressure or per-camp errors. |
| `failed` | Job threw; the route reports to Sentry and records the error when the ledger is writable. |

The route logs structured entries with `event: "scheduled_job_run"` and includes
`job`, `runId`, `invocationId`, `status`, `durationMs`, and `stats`.

`cron_scheduled_job_alerts()` is the watchdog. It:

- warns on stuck email retry backlog and abandoned retry claims, once
  `cron-email-retry` is armed;
- warns on the latest failed run for each job within the recent failure window;
- warns on orphaned `running` rows whose lease expired;
- prunes old finished ledger rows while keeping the latest success/partial and
  latest non-running row per job;
- soft-dispatches the `scheduled-job-alerts` Node job for Sentry when Vault is
  armed.

`cron_application_audit()` and `cron_webhook_alerts()` keep their PostgreSQL
`RAISE WARNING` behavior even when their Node dispatch is armed. This preserves
local log visibility and existing SQL-level checks.

## Troubleshooting

### `scheduled_job_runs` has no row after a cron tick

1. Check whether the job has actually been scheduled in `cron.job`.
2. Check the job's SQL readiness gate. For example, `cron_email_retry()` returns
   without posting when there is no due retry work.
3. Inspect Supabase logs for `_invoke_scheduled_job(...)` exceptions:
   - missing Vault `api_base_url`;
   - non-HTTPS `api_base_url`;
   - missing Vault `scheduled_jobs_key`;
   - `pg_net did not enqueue the request`.
4. Inspect `net._http_response` for 401, 503, timeouts, or Deployment
   Protection responses that stopped the request before the handler wrote a row.

### The route returns 503 `not_configured`

`SCHEDULED_JOBS_KEY` is unset or shorter than 32 characters in the
`playa-os-api` environment. Set it to the same value stored in Vault, then
redeploy the API project.

### The route returns 401

The Vault `scheduled_jobs_key` does not match the API environment
`SCHEDULED_JOBS_KEY`, or the request did not use `Authorization: Bearer <key>`.
Both values are trimmed before comparison, so trailing whitespace is not enough
to explain a mismatch.

### Runs stay `running`

The function likely died after acquiring the ledger row and before finishing it,
or the ledger write failed. `cron_scheduled_job_alerts()` reports these as
`run_orphaned` after the lease expires. Do not manually start another schedule
until the lease expires or the root cause is clear; overlapping runs can resend
emails or repeat vendor calls.

### A job is always `partial`

Read the job-specific stats in the response, API logs, and ledger. `partial`
does not always mean the invocation crashed; it can mean there was more work
than the budget allowed, a deadline was hit, or one camp/type failed while other
camps completed.

## Validation commands

```bash
pnpm test services/api/src/routes/internal/jobs.test.ts services/api/src/jobs/registry.test.ts --pool=forks
pnpm test packages/portal-data/src/ops/cron-alerts.test.ts --pool=forks
```

For migrations that touch `scheduled_job_runs`, invoker functions, or RLS,
also run the affected DB/RLS validation described in `CLAUDE.md` before pushing.
