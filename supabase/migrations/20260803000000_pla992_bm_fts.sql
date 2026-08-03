-- PLA-992: full-text search over the ingested Burning Man reference data.
--
-- Mirrors the listings FTS pattern (ADR-044): a stored generated tsvector column
-- plus a GIN index, queried with websearch_to_tsquery + @@.
--
-- Why one vector per table rather than a single events vector that includes the
-- camp name: a generated column must be IMMUTABLE and may only reference its own
-- row, so `bm_events.search_vector` cannot reach across the soft join into
-- `bm_camps.name`. Searching events by camp name is therefore an OR against the
-- joined camp's own vector — still a GIN index scan on both sides, and it avoids
-- denormalising the name into bm_events where it would drift on every re-sync.
--
-- Column weights follow the same convention as listings: 'A' is the name/title a
-- human would search by, 'B' the primary prose, 'C' secondary prose.
--
-- The indexes are composite `gin (year, search_vector)`, not `gin (search_vector)`
-- alone, which is why btree_gin is required. Every query here is scoped to a year,
-- and a plain GIN index cannot serve the year predicate: measured locally on
-- 5k events, `WHERE year = 2025 AND search_vector @@ …` planned as a seq scan even
-- for a term matching a single row, because the planner fell back to the btree
-- year index and applied the vector as a filter. With year inside the GIN index
-- both predicates land in one Index Cond and the plan becomes a bitmap index scan.

-- On the ACCESS EXCLUSIVE rewrite these ALTERs trigger (squawk
-- `adding-field-with-default`): these tables hold a few thousand rows per year
-- (2026: 2327 events, 1195 camps, 328 art), so the rewrite is milliseconds, and
-- the lock_timeout below aborts rather than queues behind a long transaction.
-- Squawk's suggested alternative — nullable column, backfill, trigger to
-- maintain it on write — reintroduces exactly the drift a generated column rules
-- out: a trigger can be missed by a bulk upsert path, and the ingest upserts
-- these tables on every sync. See ADR-067.

SET lock_timeout = '2s';
SET statement_timeout = '30s';

-- Lets a GIN index include the scalar `year` column alongside the tsvector.
CREATE EXTENSION IF NOT EXISTS btree_gin;

-- ── bm_events ───────────────────────────────────────────────────────────────
ALTER TABLE public.bm_events
  -- squawk-ignore adding-field-with-default
  ADD COLUMN IF NOT EXISTS search_vector tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(description, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(print_description, '')), 'C')
  ) STORED;

-- squawk-ignore require-concurrent-index-creation
CREATE INDEX IF NOT EXISTS idx_bm_events_search ON public.bm_events USING gin (year, search_vector);

-- ── bm_camps ────────────────────────────────────────────────────────────────
ALTER TABLE public.bm_camps
  -- squawk-ignore adding-field-with-default
  ADD COLUMN IF NOT EXISTS search_vector tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce(name, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(description, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(hometown, '')), 'C')
  ) STORED;

-- squawk-ignore require-concurrent-index-creation
CREATE INDEX IF NOT EXISTS idx_bm_camps_search ON public.bm_camps USING gin (year, search_vector);

-- ── bm_art ──────────────────────────────────────────────────────────────────
ALTER TABLE public.bm_art
  -- squawk-ignore adding-field-with-default
  ADD COLUMN IF NOT EXISTS search_vector tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce(name, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(artist, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(description, '')), 'C')
  ) STORED;

-- squawk-ignore require-concurrent-index-creation
CREATE INDEX IF NOT EXISTS idx_bm_art_search ON public.bm_art USING gin (year, search_vector);

-- Deliberately NO grant for `search_vector`.
--
-- The first draft of this migration ended with
-- `GRANT SELECT ON public.bm_events, public.bm_camps, public.bm_art TO anon, authenticated;`
-- reasoning that a newly added column needs re-granting. That is a table-level
-- grant, and it silently re-granted *every* column — including `bm_camps.contact_email`,
-- `bm_art.contact_email` and `bm_events.contact`, which 20260731000000 withholds on
-- purpose because they are PII. The runtime RLS tests caught it
-- (`bm-reference-rls.integration.test.ts`); a static read of the SQL would not have.
--
-- Nothing needs the grant. `search_vector` is only ever referenced in WHERE clauses
-- issued by dbAdmin (service role), which bypasses column privileges entirely. anon
-- and authenticated read these tables through the explicit column list in
-- 20260731000000, and that list stays exactly as it was.
