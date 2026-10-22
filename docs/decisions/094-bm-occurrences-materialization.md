# ADR-094: Materialize bm_occurrences from bm_events.occurrence_set (PLA-1183)

> Runtime discovery superseded by [ADR-118](118-burning-man-mcp-on-demand-cache.md) (2026-10-22). Historical schema/data are retained; this document records the original design.

**Status**: Accepted
**Date**: 2026-09-16
**Context**: Waffles mobile (PowerSync) reads a denormalized `bm_occurrences` table rebuilt by `sync-burn-data`. PlayaOS already mirrors camps/art/events via the `bm_sync` pgmq consumer (PLA-990) and stores `occurrence_set` JSON on `bm_events`. Copying Waffles rows is unnecessary (schema diff plan); regenerating on sync is.

## Decision

1. **Add `bm_occurrences`** keyed by `(event_uid, year, start_time)` with FK to `bm_events(uid, year)` and public SELECT RLS matching other BM reference tables.
2. **Rebuild on event sync** inside `process-queue` `bm-sync` after a successful event upsert for that year via `rebuild_bm_occurrences(p_year)`, which deletes the year and re-inserts from `bm_events.occurrence_set` (not the API payload), so a partial/empty BM response cannot wipe occurrences for events that remain in the table. Rebuild failure fails the sync run so the queue retries; after DLQ, re-enqueue an event sync for that year to repair.
3. **Port pure diff helpers** from waffles ADR-0002 into `bm-occurrence-diff.ts` with Vitest coverage — used for new-count / push copy and occurrence flattening.
4. **Do not add a second BM API fetch Edge Function** — admin/cron already enqueue `bm_sync` via existing RPCs; that is the admin-gated equivalent of Waffles' `sync-burn-data`.

## Consequences

- Mobile / PowerSync can read `bm_occurrences` after the next successful event sync for a year.
- Portal queries that already unnest `occurrence_set` keep working unchanged.

## Alternatives considered

- **Separate `sync-burn-data` Edge Function** — rejected; duplicates PLA-990 ingest.
- **Migrate Waffles occurrence rows** — rejected; regenerable derived data.
