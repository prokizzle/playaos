# Decision: pg_cron SQL functions are the only scheduled-job path

## Context

`services/workers` reimplemented five scheduled jobs in TypeScript on the same schedules as the
pg_cron SQL functions that actually run them. It was never deployed, and could not have been as
written — Lambda handlers with a Railway container manifest.

## Decision

Scheduled work is a pg_cron job calling a `SECURITY DEFINER` SQL function; queue work is
pg_cron → `_invoke_queue_worker()` → the Edge `process-queue` function. `services/workers` is
removed. See [ADR-083](../../docs/decisions/083-pg-cron-is-the-only-scheduled-job-path.md).

## Related

- [Feature: Communications](../intent/feature-communications.md)
- [Pattern: Background Queue Work](../knowledge/patterns/background-queue-work.md)
- [ADR-083](../../docs/decisions/083-pg-cron-is-the-only-scheduled-job-path.md)

## Status
- **Created**: 2026-08-19 (Phase: Build)
- **Status**: Accepted
