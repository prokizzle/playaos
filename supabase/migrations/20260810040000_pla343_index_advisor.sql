-- PLA-343: enable index_advisor + composite indexes for tenant-scoped hot paths
--
-- index_advisor (0.2.0) depends on hypopg. It recommends indexes; it does not create them.
-- See docs/runbooks/index-advisor.md for the developer workflow.
--
-- Local run (2026-08-10): seeded ~5k profiles / 3k shifts / 2k applications / 35k
-- shift_signups under a synthetic org, then ran index_advisor on 10 representative
-- tenant queries. Advisor raw output recommended single-column `created_at` indexes
-- for profiles and applications. We implement multi-tenant composites that include
-- those columns plus the org_id (and year/status) predicates the queries always use —
-- EXPLAIN confirmed sort elimination / index-only scans. Additional composites on
-- shifts and shift_signups were empty from the advisor but EXPLAIN showed clear
-- cost wins after the same seed (seq scan + sort → index scan).
--
-- CREATE INDEX CONCURRENTLY cannot run inside a transaction (Supabase migration
-- model); squawk-ignore require-concurrent-index-creation on each CREATE INDEX.

SET lock_timeout = '2s';
SET statement_timeout = '60s';

CREATE EXTENSION IF NOT EXISTS hypopg;
CREATE EXTENSION IF NOT EXISTS index_advisor;

-- Query: member list / admin directory
--   SELECT id FROM profiles
--   WHERE org_id = $1 AND status = $2
--   ORDER BY created_at DESC LIMIT 50
-- Advisor: CREATE INDEX ON public.profiles USING btree (created_at)
-- Applied as org-leading composite so the status filter + order ride the same index.
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX IF NOT EXISTS idx_profiles_org_status_created_at
  ON public.profiles (org_id, status, created_at DESC);

-- Query: application inbox
--   SELECT id FROM applications
--   WHERE org_id = $1 AND year = $2 AND status = $3
--   ORDER BY created_at DESC LIMIT 50
-- Advisor: CREATE INDEX ON public.applications USING btree (created_at)
-- Applied as org+year+status+created_at composite (covers filter + sort).
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX IF NOT EXISTS idx_applications_org_year_status_created
  ON public.applications (org_id, year, status, created_at DESC);

-- Query: season shift calendar
--   SELECT id FROM shifts
--   WHERE org_id = $1 AND year = $2
--   ORDER BY shift_date, start_time
-- Advisor: {} on seeded data; EXPLAIN went seq-scan+sort → index scan with this composite.
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX IF NOT EXISTS idx_shifts_org_year_date
  ON public.shifts (org_id, year, shift_date, start_time);

-- Query: member's own signups
--   SELECT id FROM shift_signups
--   WHERE org_id = $1 AND user_id = $2
-- Advisor: {}; EXPLAIN used idx_shift_signups_user then filtered org — composite
-- collapses to a single index cond.
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX IF NOT EXISTS idx_shift_signups_org_user
  ON public.shift_signups (org_id, user_id);
