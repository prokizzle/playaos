# 067. Burning Man full-text search uses composite `btree_gin` indexes

> Runtime discovery superseded by [ADR-118](118-burning-man-mcp-on-demand-cache.md) (2026-10-22). Historical schema/data are retained; this document records the original design.

**Status:** Accepted

**Date:** 2026-08-03

## Context

PLA-992 moved the Burning Man reference data (`bm_camps`, `bm_art`, `bm_events`) off the
request path and onto Postgres, replacing in-memory substring filtering over a capped slice
with real full-text search. ADR-044 already established the house FTS pattern for
`listings`: a stored generated `tsvector` column plus a GIN index, queried with
`websearch_to_tsquery` and `@@`.

Applying that pattern verbatim to the `bm_*` tables produced a query plan that did not use
the index, and the requirement to search events by their hosting camp's name turned out not
to be expressible as a generated column at all. Both departures are worth recording, because
both look like mistakes if you only read the resulting schema.

## Decision

### 1. Indexes are `gin (year, search_vector)`, which requires the `btree_gin` extension

Every query against these tables is scoped to a year — "what's on the playa **this year**"
is the entire question being asked. A plain `gin (search_vector)` index cannot serve the
`year` predicate, so the planner must combine it with the separate btree year index or fall
back to a filter.

Measured locally against 5,000 seeded events, `WHERE year = 2025 AND search_vector @@
websearch_to_tsquery('english', …)` planned as a **sequential scan even for a term matching
a single row**. The planner chose `idx_bm_events_year` — which matches every row, since the
fixture had one year — and applied the tsvector as a post-filter. Forcing `enable_seqscan =
off` confirmed the GIN index was built and usable in isolation (`Bitmap Index Scan on
idx_bm_events_search` once the `year` predicate was dropped); it simply was not selected for
the query shape the application actually issues.

Putting `year` inside the GIN index resolves it. Both predicates land in a single
`Index Cond` and the plan becomes a bitmap index scan, at 0.02% and at 10% selectivity:

```
Bitmap Heap Scan on bm_events
  Recheck Cond: ((year = 2025) AND (search_vector @@ '''vespertin'''::tsquery))
  ->  Bitmap Index Scan on idx_bm_events_search
        Index Cond: ((year = 2025) AND (search_vector @@ '''vespertin'''::tsquery))
```

Indexing a scalar column inside GIN needs the `btree_gin` extension, so the migration
enables it. This is the first use of `btree_gin` in the schema; `listings` does not need it
because its FTS queries are not scoped by a second column.

### 2. Each table gets its own vector; event-by-camp-name search is an `OR` across the join

PLA-992 asked for full-text search over "title, description, and camp name". The camp name
lives in `bm_camps`, not `bm_events`, and a `GENERATED ALWAYS AS … STORED` column must be
`IMMUTABLE` and may only reference its own row. `bm_events.search_vector` therefore *cannot*
include the camp name — this is a Postgres constraint, not an oversight.

The two available options were:

1. **Denormalise** `bm_camps.name` into a `bm_events.hosted_by_camp_name` column, maintained
   by the ingest consumer or a trigger, and include it in the event vector.
2. **Give each table its own vector** and have event search match the event's vector `OR`
   the joined camp's vector.

We chose (2). Denormalising introduces a value that must be kept correct on every re-sync —
the ingest upserts on `(uid, year)` per resource independently, so a camp rename would leave
stale names on events until the event resource happened to re-sync, and nothing would report
the drift. Option (2) has no such failure mode, and because both sides are GIN-indexed the
`OR` is still served by index scans rather than a scan of either table.

The cost is that a query touching camp names reads two indexes instead of one. That is
acceptable at this data size (~2k events, ~300 camps per year).

## Consequences

- `btree_gin` is now a required extension. It ships with Postgres in `contrib` and is
  available on Supabase; the migration creates it with `IF NOT EXISTS`.
- The composite index only helps queries that supply `year`. Every current caller does, via
  `currentBmYear()` or an explicit parameter. A future caller that searches across all years
  will not use this index and should be given its own.
- Adding a searchable column to any of these tables means editing the generated expression,
  which rewrites the table. These tables are small and fully re-derivable from upstream, so
  that is cheap — but it is not free, and it is why the vectors cover only the fields worth
  searching rather than every text column.
- `bm_events.search_vector` deliberately does not cover camp names. Anyone adding a query
  that searches events must include the camp-vector `OR`, or camp-name matches will silently
  not be found. `listBmEvents()` in `packages/db/src/queries/bm.ts` is the reference.
