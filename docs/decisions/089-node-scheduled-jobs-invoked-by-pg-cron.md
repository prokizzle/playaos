# ADR-089: Scheduled jobs that need Node run on services/api, invoked by pg_cron

**Status**: Accepted. Amends [ADR-083](083-pg-cron-is-the-only-scheduled-job-path.md). This record schedules nothing: the path ships switched off in PLA-1185 PR 3, and each job is armed separately (PLA-1211 for email retry).
**Date**: 2026-09-14
**Context**: PLA-1185 maps waffles-admin's 16 scheduled jobs onto PlayaOS for the cutover (PLA-1168). ADR-083 allows two execution paths, a plpgsql function or a queue drained by the Edge `process-queue` function, and names the missing third as a risk (ADR-083:33). Six Waffles jobs are selected for that third path: email retry, reminders, kitchen briefing, Givebutter reconciliation, Givebutter webhook-activity import and Google token health. The first five need `@playa-os/portal-data`, a camp's own email provider, the AI SDK or a Givebutter API key — pg_cron runs only SQL, and Edge Functions cannot import workspace packages (`supabase/functions/process-queue/consumers/email-retry.ts:1-4`). Google token health is different: an Edge function already refreshes `admin_google_tokens` with service-role RPCs (`supabase/functions/cron-token-expiry/index.ts`), but PLA-1216 intentionally moves it onto the Node path (and deletes the Edge function) so calendar token health shares the same run ledger, key, and arming contract as the other cutover jobs rather than keeping a one-off Edge cron.

## Decision

### 1. pg_cron stays the only scheduler, with three execution paths

| Path | Chain | Use for |
|---|---|---|
| SQL | pg_cron → `SECURITY DEFINER` plpgsql function | Set-based work over the database: stale bookings, draft cleanup, the audits |
| Queue | pg_cron → `_invoke_queue_worker('<queue>')` → Edge `process-queue` consumer ([ADR-069](069-queue-worker-vault-and-loud-failure.md)) | Draining pgmq queues that producers fill |
| **Node (new)** | pg_cron → optional `cron_<job>()` readiness gate → `public._invoke_scheduled_job('<job>')` → pg_net POST → `services/api` `POST /api/internal/jobs/:job` → registry handler → `@playa-os/portal-data` | Only the cases in §2 |

There is no Vercel Cron, no `services/workers` and no other scheduler. The Node path adds an execution target, not a scheduler: every schedule still lives in `cron.job`.

### 2. Selection rule

Use the Node path only when a job needs at least one of these:

- **Domain logic in `@playa-os/portal-data`.** Domain logic stays there ([ADR-054](054-api-paradigm-rest-canonical-trpc-frozen.md)); a copy in SQL or Deno is a fork.
- **Rendered email, or a camp's own email provider.** `getEmailProvider` resolves the provider per org in Node (`packages/portal-data/src/email/providers/resolve.ts:20-41`). The queue email path bypasses org providers and uses the global Resend key (`packages/portal-data/src/email/client.ts:75-77`).
- **The AI SDK.**
- **Vendor credentials that only Node resolves.** For example, the Givebutter secret RPC returns the webhook secret, not the API key (`supabase/migrations/20260718010000_pla927_givebutter_credentials_vault.sql:20-35`).

Everything else stays on the SQL or queue path. A job that fits in SQL is SQL.

### 3. The contract

1. **Invoker.** `public._invoke_scheduled_job(job_name)`:
   - is `SECURITY DEFINER` with `search_path = ''`;
   - rejects a job name that fails `^[a-z][a-z0-9-]{1,62}$`;
   - reads Vault `api_base_url` and `scheduled_jobs_key`, newest row first;
   - `RAISE`s when either secret is missing, or when pg_net returns no request id.

   That is the ADR-069 shape (`supabase/migrations/20260910040000_pla1158_gate_queue_worker_on_pending_work.sql:104-114,130-132`). Only `service_role` gets EXECUTE.
2. **A separate key.** `scheduled_jobs_key` is its own Vault row, paired with its own `SCHEDULED_JOBS_KEY` env var on `playa-os-api`. It never reuses `queue_worker_key`, so the Edge credential never reaches Vercel and each key rotates on its own.
3. **The key check fails closed.** Middleware takes a SHA-256 of both values and compares the digests with `timingSafeEqual`, so the check neither leaks length nor throws on a length mismatch.
   - Key unset or shorter than 32 characters: **503**.
   - Mismatch: **401**.
   - It does not copy the plain `!==` in `services/api/src/routes/webhooks/db.ts:35`.
4. **The registry is the only handler.**
   - `/api/internal/jobs/:job` dispatches to a static registry of jobs; an unknown job is 404.
   - The body is a strict Zod `{ invocationId, scheduledAt }`.
   - Nothing else mounts under `/api/internal`.
   - The registry includes a no-op `ping` job for the arming probe, so proving the route is reachable never runs real work.
5. **Run ledger with a lease.** Every run writes a `scheduled_job_runs` row. `scheduled_job_runs` has its own status check constraint (added in PLA-1185 PR 3) allowing `running`, `success`, `failed` and `partial`. The first three names follow the convention of `bm_sync_runs`, whose separate constraint allows exactly those (`supabase/migrations/20260731000000_pla989_bm_reference_tables.sql:129`); `partial` is new. The two tables share naming only, not a constraint.
   - A partial unique index on `(job) WHERE status = 'running'` enforces one live run per job, and a concurrent tick returns `skipped`.
   - **Acquisition is atomic and reaps expired leases.** In one transaction it marks every `running` row whose `lease_expires_at` has passed as `failed` (`error = 'lease_expired'`), then inserts the new `running` row. The index alone is not a lease: without the reap, a handler that died would leave a `running` row that makes every later tick return `skipped` indefinitely.
   - **The lease must outlast the route's `maxDuration` plus the pg_net timeout**, or a live run can be reaped and started a second time.
   - The lease guards the route only; code that calls an executor directly is not covered.
   - Old rows are pruned.
6. **The watchdog catches a job that never ran.** `cron_scheduled_job_alerts()` raises a warning for each of these:
   - the latest run failed;
   - a `running` row whose lease has expired;
   - an armed job with **no recent success, including no row at all**, after an arming grace of one full schedule interval for that job (so a newly armed job is not warned before its first tick is due).

   The last branch is required. A wrong key, a 503 or Vercel Deployment Protection stops the request before the handler, so no ledger row is written, and pg_net cannot see the response ([ADR-069](069-queue-worker-vault-and-loud-failure.md):92-96). A timeout can go either way: it may cut the request off before the handler starts (no row, caught by the no-recent-success branch), or after the handler has written its `running` row, in which case the run never records an outcome and its lease expires (caught by the expired-lease branch, and reaped on the next acquisition). It follows `cron_bm_sync_alerts`'s `never_run` branch (`supabase/migrations/20260803120000_pla993_bm_sync_alerts.sql:40-44`). A job with a backlog, such as email retry, also alerts on due rows older than 24 hours.
7. **Sentry on failure.** A handler that throws marks its run `failed` and calls `captureException` with `{ job, runId, invocationId }` (`services/api/src/lib/sentry.ts:66`). Per-camp catches in §4 also call `captureException` for that camp (or the handler aggregates and throws after the fan-out) so a `partial` run is visible in Sentry, not only in the ledger. A warning in a log nobody reads is not enough (ADR-069:99-103).
8. **Ships switched off.** The migration that adds a job creates functions and tables, but no `cron.schedule`. A later migration arms each job, and only after all of these:
   - `SCHEDULED_JOBS_KEY` is set on `playa-os-api`;
   - the job's own runtime env is set on `playa-os-api`. For email retry that is `INTEGRATION_ENCRYPTION_KEY` (`packages/portal-infra/src/crypto/integration.ts:18-19`), SES credentials and `AWS_REGION` (`packages/portal-data/src/email/providers/ses.ts:30`), as PLA-1211 lists. A job armed without its env fails on every run;
   - the project is redeployed after both;
   - the `ping` probe returns 200;
   - the Vault rows exist.

   Until then the route answers 503.

### 4. Rules for per-camp jobs

- **One POST per job, not one per camp.** The fan-out over camps happens in Node.
- **Camps run one at a time**, each in its own try/catch. One camp's failure is recorded and the next camp still runs. A run that reaches its deadline resumes from `stats.nextOrgId`, but every per-camp handler must also be idempotent (or claim durable work per camp) so a timeout after side effects but before the checkpoint does not double-send.
- **The year is the camp's active year** (`getActiveYear(orgId)`, `packages/portal-data/src/queries/active-year.ts:9`). A camp with no active year is skipped. It never falls back to the server's calendar year, which `getActiveCampYear` does (`:22-25`).
- **Camp identity comes from the database.** Never `getDefaultOrgId()`. It returns env `DEFAULT_ORG_ID` when that is set, which pins every camp to one org (`packages/portal-auth/src/context.ts:64`), and otherwise throws when more than one org exists (`:71`). Never env identity either, such as `EMAIL_FROM`, `KITCHEN_LEAD_EMAIL` or `DEFAULT_ORG_ID`. Sender, recipients and toggles are per-org data.
- **Every query is filtered by `orgId`, joins included.**

### 5. `/api/internal/*` is machine-only

[ADR-054](054-api-paradigm-rest-canonical-trpc-frozen.md):52 sends new work to `/api/v1`, and [ADR-087](087-authenticated-writes-move-to-api-v1.md) narrows `/api/embed/v1`. `/api/internal/*` is neither. It is also not the first mount outside them: `/api/webhooks/db` (`services/api/src/index.ts:75`) and `/api/public` (`:101`) already sit outside `/api/v1`.

The carve-out has four limits:

- Its only caller is pg_cron through pg_net. A person, a camp app or the SDK never calls it.
- It is not in OpenAPI or `@playaos/api-client`, and it is not one of ADR-087's surfaces. It is never a product surface.
- Its only credential is `SCHEDULED_JOBS_KEY`.
- An endpoint that a person or a camp app calls goes to `/api/v1`.

### 6. Prior art that does not meet this contract

PLA-328 already POSTs from Postgres to `services/api`:

- The trigger `trg_member_status_change` on `profiles` runs `handle_member_status_change()` (`supabase/migrations/20260612211642_pla_328_db_webhooks.sql:53-57`).
- That function reads the GUCs `app.webhook_endpoint` and `app.webhook_secret`. When the endpoint is unset, it raises a warning and skips the call (`:22-28`).
- The receiver compares the secret with `!==` (`services/api/src/routes/webhooks/db.ts:35`).

GUC credentials and skipping on missing config are exactly what ADR-069 replaced. The trigger should move onto the Vault-backed invoker or be retired; this ADR does not change it. PLA-1220 makes that call, checks whether the GUC is set in production (unverified here), and fixes the `!==` compare if the route stays.

### 7. Amendments to ADR-083

- **ADR-083:9 and :11** say scheduled work is a pg_cron job calling a `SECURITY DEFINER` SQL function or a queue worker, and that "There is no Node service running scheduled jobs." pg_cron is still the only scheduler, but a job that meets §2 now runs its handler on `services/api`. `services/workers` stays removed.
- **ADR-083:33** warned that if scheduled work had to leave the database, "that path has to be rebuilt rather than revived". This ADR is that rebuild: a route on `services/api`, not a revived `services/workers`.
- **ADR-083:38** re-enabled token expiry by setting the secrets, deploying the Edge function and rescheduling it onto a Vault-backed invoker. **That path is replaced.** When the calendar integration onboards its first admin, token health runs on the Node path instead (PLA-1216), and the Edge `supabase/functions/cron-token-expiry` function is deleted rather than deployed.
- The rest of ADR-083 stands.

## Rationale (or "Why X over Y")

**It keeps one schedule inventory.** ADR-083 showed that pg_cron is the scheduler that actually runs. A third execution path behind it keeps every schedule in `cron.job` and every tick in `cron.job_run_details`. Schedules change through reviewed migrations, which apply on merge.

**It reuses code that already exists.** `processDueRetries`, the Givebutter processors and `generateKitchenBriefing` are TypeScript in portal-data. Calling them keeps one implementation per behaviour and makes job logic unit-testable, which ADR-083:34 said SQL job logic is not.

**`services/api` is the right host.** It is one host with no tenant, and it already has Sentry and structured logging. The portal is a per-camp host, while a scheduled job spans camps.

**A separate key keeps blast radius small.** A leaked `SCHEDULED_JOBS_KEY` can start a registered job, and nothing else. It cannot drain queues or call Edge functions.

## Consequences

### Good

- Every Waffles job has a recorded counterpart, a drop with a reason, or a ticket (see the mapping below).
- Failures are visible at three levels: the ledger row, a watchdog that also catches runs that never happened, and Sentry.
- Adding a job is a registry entry plus a migration, under a contract that is already reviewed.

### Bad / Risks

- **pg_net is fire-and-forget.** `cron.job_run_details` reports success even when the route answers 401 or 503, or times out. Only the watchdog's no-recent-success branch and `net._http_response` show it (ADR-069:92-96).
- **The retry executor needs tenancy fixes before email retry is armed.** None of these is fixed by this ADR; PLA-1185 PR 3 fixes them, and PLA-1211 arms the job only afterwards.
  - The From address is global: env `EMAIL_FROM`, falling back to a hardcoded `info@playaos.app` (`packages/portal-data/src/email/retry-executor.ts:15-19`; `packages/portal-data/src/config/camp.ts:50-51`). Yet the retry sends through the camp's own provider (`retry-executor.ts:112`), so a camp's SMTP or Resend account would be asked to send as PlayaOS. Each camp's mail has to go out under that camp's own From.
  - The circuit breaker is keyed only by recipient domain, and every camp shares it (`packages/portal-data/src/email/circuit-breaker.ts:60-78`).
  - Advisory lock `90210` is taken and released in separate `dbAdmin.execute` calls (`retry-executor.ts:35,166`) on a pooled client (`packages/db/src/client.ts:31`), so the release can land on a different connection. PR 3 removes the lock: the run-ledger lease guards the route (§3.5), and a per-row `in_progress` claim guards the rows.
  - Rows are never claimed: the `in_progress` status exists (`supabase/migrations/20260612211518_pla_732_email_retries.sql:9`), but the executor never sets it.
  - A row claim needs crash recovery. PR 3's claim moves a row from `pending` to `in_progress` and records when it was claimed. Before selecting due rows, the executor returns any row claimed longer ago than the claim timeout back to `pending`; the timeout is longer than the job's deadline, so a live run never loses its rows. Without that step, a process that dies mid-send leaves the row `in_progress` forever, because only `pending` rows are ever selected.
  - The SMTP transport sets no timeouts (`packages/portal-data/src/email/providers/smtp.ts:18-23`).
- **Two things on `playa-os-api` are unverified.** Neither the Vercel function duration default nor Deployment Protection has been checked. Nothing in `services/api` exports `maxDuration` today. PR 3 adds a dedicated route segment beside the catch-all, following `services/api/app/mcp/route.ts`, and confirms it in the build route table. The `ping` probe checks protection before anything is armed.
- **Parity is reduced for three jobs.** Waffles' application-audit emailed admins a digest, and its webhook-alerts raised Sentry issues. On PlayaOS both only raise log warnings until PLA-1218. Reconciliation also sends no confirmation email when it promotes a payment, which Waffles did (#12).
- **The SQL jobs will hit the Phase 3 import.** `cron_draft_cleanup` hard-deletes drafts older than 30 days, and `cron_stale_bookings` expires bookings (`supabase/migrations/20260327000000_migrate_cron_to_pg_cron.sql:19-32,60-64`). Imported Waffles rows are in scope for the first run. This is noted on PLA-1170.
- **One more credential to rotate.** Rotate Vercel first, then insert the newer Vault row, which wins because the invoker reads the newest row first.
- **The gate functions are still SQL**, covered by text tests only (ADR-083:34).

## What we considered and rejected

- **Re-implementing the jobs in Deno on the queue path.**
  - Edge Functions cannot import portal-data, so reconciliation, reminders and the briefing would be forks.
  - Email retries sent from Deno would lose camp providers (the queue path uses global config, `packages/portal-data/src/email/client.ts:75-77`).
  - The Deno retry recorder inserts a fresh `pending` row with `retry_count: 0` (`supabase/functions/process-queue/consumers/email-retry.ts:38-50`), so it would reset the attempt cap.
  - The Givebutter API key is resolved only in Node.
- **Re-queueing email retries from SQL.** Same loss of camp providers, and SQL would duplicate the backoff and cap in `retry-config.ts`.
- **Vercel Cron.** It is a second scheduler, against ADR-083, with schedules in per-project `vercel.json` files outside `cron.job`. PlayaOS runs none (root `vercel.json:12`, `"crons": []`), and Waffles' 12 Vercel Cron routes are what the cutover retires.
- **An endpoint hosted on the portal.** The existing `apps/portal/src/app/api/cron/*` routes are unscheduled and sit behind portal auth: `/api/cron` is not in the public paths (`apps/portal/src/middleware.ts:25-33`). And the portal is a per-camp host, while a job spans camps.
- **Reusing `queue_worker_key`.** It would put the Edge credential into a Vercel project and tie two unrelated consumers to one rotation.
- **One POST per camp from SQL.** Tenant iteration would move into plpgsql, and pg_net requests would multiply along with failures nobody can see. A partial run would become N unrelated runs with no shared ledger or deadline.

## Mapping of record: waffles-admin's 16 scheduled jobs

**Waffles sources**, all read at waffles-admin `origin/main` [`cada2f3c`](https://github.com/feeling-mindful/waffles-admin/commit/cada2f3c):

- 12 Vercel Cron routes (`vercel.json:2-51`);
- pg_cron migrations `00248`/`00251` (burn data), `00249` (email drain) and `00258` (photo export);
- the Edge `givebutter-queue-consumer`, scheduled by hand.

PlayaOS citations are at this ADR's commit. "Keep" means PlayaOS already runs a counterpart.

| # | Waffles job (schedule) | Decision | PlayaOS mechanism | Ticket |
|---|---|---|---|---|
| 1 | `reminders` (`0 9 * * 4`) | **Port, Node path** | Per-camp, per-type toggles, off by default; a send ledger per org, type, profile and week; active camp year; email only, since push waits on PLA-1182. Replaces `getCronRemindersEnabled` / `setCronRemindersEnabled`, which resolve the org through `getDefaultOrgId` (`packages/portal-data/src/settings/cron-reminders.ts:19-34,40-42`) | PLA-1214 |
| 2 | `kitchen-briefing` (`0 4 * * *`) | **Port, Node path** | `generateKitchenBriefing` (`packages/portal-data/src/ai/index.ts:26`). A per-camp opt-in and recipient replace Waffles' `KITCHEN_LEAD_EMAIL` env var (waffles `src/lib/email/send-kitchen-briefing.ts:80`). Camps with no menu rows are skipped before any AI call, and the ledger row is written before the call | PLA-1215 |
| 3 | `stale-bookings` (`0 3 * * *`) | **Keep** | `cron_stale_bookings()` (`supabase/migrations/20260327000000_migrate_cron_to_pg_cron.sql:8-43,169`) | — |
| 4 | `application-audit` (`0 4 * * *`) | **Reduced: log-only until PLA-1218** | `cron_application_audit()` (`20260327000000_…:81-109,171`) raises a warning. Waffles emailed admins a digest (waffles `src/app/api/cron/application-audit/route.ts:91-111`). The per-camp rewrite is PR #1957 | PLA-1218 |
| 5 | `draft-cleanup` (`0 2 * * *`) | **Keep** | `cron_draft_cleanup()` (`20260327000000_…:49-75,170`) | — |
| 6 | `webhook-alerts` (`0 */6 * * *`) | **Reduced: log-only until PLA-1218** | `cron_webhook_alerts()` (`20260327000000_…:115-138,172`) raises a warning. Waffles raised one Sentry issue per provider (waffles `src/app/api/cron/webhook-alerts/route.ts:67-70`). The per-camp, per-provider rewrite is PR #1957 | PLA-1218 |
| 7 | `token-expiry` (`0 6 * * *`) | **Port, Node path, when triggered; may block the cutover** | Stays unscheduled until the calendar integration onboards its first admin (`supabase/migrations/20260803230000_unschedule_cron_token_expiry.sql`, ADR-083:38). A Node job then replaces the Edge function, which is deleted. Waffles and the Edge function both cover only `admin_google_tokens` (waffles `src/app/api/cron/token-expiry/route.ts:65,118`; `supabase/functions/cron-token-expiry/index.ts:81`). Also covering `org_google_connections` is extra scope, not parity. **It may block the cutover** if Waffles holds `admin_google_tokens` rows, because importing them in Phase 3 would be the first-admin trigger; PLA-1216 counts them and decides | PLA-1216 |
| 8 | `email-retry` (`*/15 * * * *`) | **New on the Node path; cutover blocker** | `cron_email_retry()` readiness gate → `public._invoke_scheduled_job('email-retry')` → `processDueRetries`. Every `email_retries` row carries `org_id` (`supabase/migrations/20260612211518_pla_732_email_retries.sql:40`). Built switched off in PLA-1185 PR 3, with the executor fixes listed under Risks | PLA-1211 |
| 9 | `givebutter-catalog-sync` (`15 3 * * *`) | **Drop** | PlayaOS keeps no local catalog. Campaigns are read live (`packages/portal-data/src/givebutter/campaigns.ts:45`), and dues resolve through `givebutter_tier_mappings` (`:154-169`). The portal route writes nothing (`apps/portal/src/app/api/cron/givebutter-catalog-sync/route.ts`) and is deleted in PLA-1185 PR 3 | — |
| 10 | `givebutter-tier-drift-check` (`0 13 * * *`) | **Drop** | It watched Waffles' `givebutter_active_tier` row and the age of the catalog sync (waffles `src/app/api/cron/givebutter-tier-drift-check/route.ts:9,24-26,50`). Neither exists in PlayaOS. Its one useful check, a mapped campaign that went inactive, moves into reconciliation as an alert when a campaign in `givebutter_tier_mappings` is no longer active | PLA-1212 |
| 11 | `givebutter-webhook-activities` (`*/15 * * * *`) | **Port, Node path** | Imports each camp's failed deliveries, from a stored cursor, into `webhook_logs` with their payload, so the `givebutter_replay` consumer can read them; `givebutter_webhook_activities` is only for de-duplication. **The replay consumer has to be fixed first.** It sends `x-org-host` (`supabase/functions/process-queue/consumers/givebutter-replay.ts:106-114`), the portal middleware overwrites that header (`apps/portal/src/middleware.ts:243`), and the receiver resolves the camp from it (`apps/portal/src/app/api/webhooks/givebutter/route.ts:119-126`). So a replay reaches the wrong camp and fails closed with 401 (`:138-155`). The Edge fix must be deployed before the producer merges | PLA-1213 |
| 12 | `givebutter-transaction-reconciliation` (`0 * * * *`) | **Port, Node path; cutover blocker** | Hourly, per active Givebutter integration. A local `pending` payment that the API reports as succeeded goes through `processGivebutterPayment`, and refunds go to the existing `givebutter_refund` queue. **An unmatched transaction triggers one alert, recorded in a persistent marker, and never creates a payment.** That matches Waffles (waffles `src/lib/givebutter/sync-transactions.ts:125-172`, against promotion at `:217-233`); the processor would otherwise save an unmatched payer with `user_id` null (`packages/portal-data/src/givebutter/processors/process-payment.ts:141-146`). **False refunds**, a locally refunded payment whose transaction shows no refund, alert once through the same marker; Waffles logged them on every run (`:177-208`). **Reconciliation sends no confirmation email**, which differs from Waffles, whose promotion "fires the deferred confirmation" (`:213-214`). Before any of this, the API transaction schema has to gain `line_items` and `payment_method` (`packages/portal-data/src/givebutter/response-schemas.ts:19-37`). The time filter is still open: PLA-767 found `after` is a cursor (`packages/portal-data/src/givebutter/reconciliation.ts:28-32`) | PLA-1212 |
| 13 | `email-drain-worker` (every minute) | **Keep** | `process-email-queue` → `_invoke_queue_worker('email')` (`supabase/migrations/20260614172623_fix_pgmq_cron_missing_ok.sql:49`), gated on pending work (`20260910040000_…:70-95`) | — |
| 14 | `photo-export-drain-worker` (every minute) | **Out of scope: the feature is missing** | PlayaOS has no photo ZIP export. Porting or dropping the five admin photo routes and their drain is a feature decision | PLA-1217 |
| 15 | `sync-burn-data-6h` (`0 */6 * * *`) | **Keep the sync** | `enqueue-bm-sync` plus the `bm_sync` consumer (`supabase/migrations/20260801120000_pla990_bm_sync_pipeline.sql:62-75`). The member push belongs to the Expo push and burn-data tickets | PLA-1182, PLA-1183 |
| 16 | `givebutter-queue-consumer` (Edge, scheduled by hand) | **Keep** | Waffles' consumer drains three queues, `gb_webhook_replay`, `gb_refund_apply` and `gb_orphan_code_cleanup` (waffles `supabase/functions/givebutter-queue-consumer/index.ts:20`), and runs in idle/safe mode, keeping real work queued rather than processing it (`:2-6`). PlayaOS schedules all three consumers: `process-givebutter_refund`, `process-givebutter_replay` and `process-givebutter_orphan_cleanup` (`20260614172623_…:54-56`), behind a key check (`supabase/functions/process-queue/index.ts:172-179`). `givebutter_replay` has no producer until PLA-1213, and `givebutter_orphan_cleanup` has no producer at all | — |

**Retiring the Waffles routes.**

- **From the Phase 3 data cutover:** each of the 12 Waffles routes becomes a shim that returns `200 {skipped:"moved_to_playaos"}`. A route is shimmed in the release that arms its PlayaOS counterpart or records its drop, and at the earliest at the Phase 3 cutover, so Waffles and PlayaOS never both run the same job.
  - The kept, reduced and dropped jobs (#3–#6, #9, #10) and the cutover blockers (#8, #12) are shimmed at the cutover itself.
  - Reminders, kitchen briefing, webhook-activity import and token health (#1, #2, #11, #7) do not block the cutover, unless PLA-1216 makes #7 a blocker. Their Waffles routes stay live until their tickets arm a counterpart. If the cutover leaves such a route without the data it reads, that job lapses for Waffles until then. The lapse is accepted.
- **Phase 6:** the routes and their `vercel.json` entries are deleted (PLA-1219).
- **The two PlayaOS portal routes** (`apps/portal/src/app/api/cron/{email-retry,givebutter-catalog-sync}`) are not Waffles routes. Nothing schedules them, and PLA-1185 PR 3 deletes them.

## Related

- [ADR-083: pg_cron SQL functions are the only scheduled-job path](083-pg-cron-is-the-only-scheduled-job-path.md): amended here
- [ADR-069: Queue-worker cron auth, Vault secrets, loud failure](069-queue-worker-vault-and-loud-failure.md): the invoker and failure pattern this follows
- [ADR-054: REST v1 is canonical, tRPC is frozen](054-api-paradigm-rest-canonical-trpc-frozen.md): the carve-out in §5
- [ADR-087: The admin surface and authenticated member writes belong on /api/v1](087-authenticated-writes-move-to-api-v1.md)
- [ADR-085: waffles-admin consumes the public API](085-waffles-consumes-the-public-api.md)
- [Context decision 031](../../context/decisions/031-node-scheduled-jobs-via-api.md)
- [Context decision 025](../../context/decisions/025-pg-cron-scheduled-jobs.md)
- [Waffles ↔ PlayaOS feature freeze](../plans/waffles-feature-freeze.md)
- [Waffles ↔ PlayaOS API coverage](../plans/waffles-api-coverage.md)
