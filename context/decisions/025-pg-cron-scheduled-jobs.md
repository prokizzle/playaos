# Decision: pg_cron SQL functions are the only scheduled-job path

## Context

`services/workers` reimplemented five scheduled jobs in TypeScript on the same schedules as the
pg_cron SQL functions that actually run them. It was never deployed, and could not have been as
written — Lambda handlers with a Railway container manifest.

## Decision

Scheduled work is a pg_cron job calling a `SECURITY DEFINER` SQL function; queue work is
pg_cron → `_invoke_queue_worker()` → the Edge `process-queue` function. `services/workers` is
removed. See [ADR-083](../../docs/decisions/083-pg-cron-is-the-only-scheduled-job-path.md).

**Amended by ADR-089 ([031](031-node-scheduled-jobs-via-api.md)) in three places.**
- pg_cron is still the only scheduler, but scheduled work is no longer only SQL or a queue. A job
  that needs Node runs its handler on `services/api`: pg_cron → `_invoke_scheduled_job()` →
  `POST /api/internal/jobs/:job` → portal-data.
- That path is the rebuild ADR-083's risk anticipated, not a revived `services/workers`.
- When token expiry is re-enabled, it runs on that path (PLA-1216), not as the Edge function.

## Related

- [Feature: Communications](../intent/feature-communications.md)
- [Pattern: Background Queue Work](../knowledge/patterns/background-queue-work.md)
- [Decision: Scheduled Jobs That Need Node Run on services/api](031-node-scheduled-jobs-via-api.md) — amends this decision
- [ADR-083](../../docs/decisions/083-pg-cron-is-the-only-scheduled-job-path.md)
- [ADR-089](../../docs/decisions/089-node-scheduled-jobs-invoked-by-pg-cron.md)

## Status
- **Created**: 2026-08-19 (Phase: Build)
- **Status**: Accepted
