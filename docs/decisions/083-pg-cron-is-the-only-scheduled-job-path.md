# ADR-083: pg_cron SQL functions are the only scheduled-job path

**Status**: Accepted; amended in part by [ADR-089](089-node-scheduled-jobs-invoked-by-pg-cron.md)
**Date**: 2026-08-19
**Context**: PLA-929. `services/workers` implemented five scheduled jobs in TypeScript that pg_cron already runs as SQL functions, on identical schedules. It was never deployed.

> **⚠️ Amended in part by [ADR-089](089-node-scheduled-jobs-invoked-by-pg-cron.md).** pg_cron is still the only scheduler, and `services/workers` stays removed, but three statements below are **historical**:
>
> - **Decision:** "There is no Node service running scheduled jobs." A job that needs Node now runs its handler on `services/api` (`POST /api/internal/jobs/:job`), invoked from pg_cron through a Vault-backed invoker.
> - **Bad / Risks:** "that path has to be rebuilt rather than revived." ADR-089 is that rebuild.
> - **Notes:** the token-expiry re-enable path (set the Edge secrets, deploy the Edge function, reschedule it). When the calendar integration onboards its first admin, token health runs on the ADR-089 Node path instead (PLA-1216), and the Edge `cron-token-expiry` function is deleted rather than deployed.
>
> For current scheduled-job rules, follow ADR-089 for Node jobs and this ADR for SQL and queue jobs.

## Decision

Scheduled background work runs as a pg_cron job invoking a `SECURITY DEFINER` SQL function in the database. Queue work runs as pg_cron → `_invoke_queue_worker()` → the Supabase Edge `process-queue` function.

`services/workers`, `railway.json`, `services/workers/railway.toml` and `docs/railway-deploy.md` are removed. There is no Node service running scheduled jobs.

## Rationale (or "Why X over Y")

**It was duplicate, not redundant.** `src/cron-runner.ts` scheduled the same five jobs at the same times as pg_cron — draft-cleanup 2am, stale-bookings 3am, application-audit 4am, token-expiry 6am, webhook-alerts every 6h — and the handlers reimplemented the SQL. `cron_stale_bookings()` and `stale-bookings.ts` both expire confirmed bookings past `ends_at` and revert the matching applications.

**pg_cron is the path that actually runs.** `cron.job_run_details` over the seven days to 2026-08-19: `cron-application-audit`, `cron-draft-cleanup` and `cron-stale-bookings` 7 successful runs each, `cron-webhook-alerts` 28, no failures.

**`services/workers` was not deployed, and could not have been as written.** `src/index.ts` described "standalone Lambda functions deployed separately" via EventBridge, while the deploy manifest was a Railway Dockerfile whose `CMD` ran a `node-cron` loop. Those are different architectures. There was no deploy workflow (CI ran `tsc` only), no `start` script, and no IaC. [ADR-049](049-ses-delivery-event-ingestion.md) had already recorded that it "has no deploy target today" and declined to put a long-poller there for that reason.

**Keeping it was the alternative.** A service that cannot be deployed as written, duplicates live logic, and is kept compiling by a CI step is worse than no service: it reads as the thing that runs those jobs, so the next person changing a schedule or a job's behaviour has two implementations to find and one that silently does nothing. `wrapHandler` also swallowed every error into an empty `catch`, so had it ever been deployed, failures would have been invisible.

## Consequences

### Good

- One implementation per job. Changing `cron_stale_bookings()` changes the behaviour, with no second copy to keep in step.
- Removes a CI step that built a service nothing deploys.
- Removes the possibility of a future double-run: had the Railway container ever been started, four jobs would have executed twice at the same minute.

### Bad / Risks

- The TypeScript handlers are gone. If scheduled work later needs to leave the database — for something that cannot be expressed in plpgsql, or that needs a library — that path has to be rebuilt rather than revived. Git history holds the previous implementation.
- Job logic now lives in SQL functions, which are harder to unit test than TypeScript. The runtime RLS suite covers the database, but these functions have no direct test coverage; that gap predates this change and is not closed by it.

## Notes

`cron-token-expiry` is a separate case and stays as it is. `20260803230000_unschedule_cron_token_expiry.sql` deliberately unscheduled it: `admin_google_tokens` is empty, the `GOOGLE_*` Edge secrets do not exist, and the target function was never deployed, so the job only ever produced a daily GUC error. That migration records the trigger for re-enabling it — when the calendar integration onboards its first admin, set the secrets, deploy the function and re-schedule onto a Vault-backed invoker. Deleting `services/workers` removes the only other implementation of that job, which was equally dormant.

## Related

- [ADR-049: SES delivery event ingestion](049-ses-delivery-event-ingestion.md)
- [ADR-045: Queue package extraction](045-queue-package-extraction.md)
- [ADR-089: Scheduled jobs that need Node run on services/api, invoked by pg_cron](089-node-scheduled-jobs-invoked-by-pg-cron.md) — amends this ADR's Decision (a job that needs Node runs its handler on `services/api`, still scheduled only by pg_cron), its Bad/Risks ("that path has to be rebuilt") and the token-expiry re-enable path in Notes
