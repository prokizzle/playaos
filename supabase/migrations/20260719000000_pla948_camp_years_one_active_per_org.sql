set lock_timeout = '2s';
set statement_timeout = '30s';

-- PLA-948: enforce the app-wide invariant that each org has at most one active
-- camp_years row. Every "active camp year" view (PLA-942/944/946/947) joins or
-- scalar-subquery-selects on status = 'active' assuming a single row per org;
-- without this constraint a second active row duplicates member rows in those
-- views and makes member_current_year nondeterministic. Verified no org
-- currently violates it before applying.
--
-- Partial unique, non-concurrent: CONCURRENTLY can't run inside the transactional
-- migration, and camp_years is tiny (a handful of rows per org) so the brief
-- SHARE lock is fine.
create unique index if not exists camp_years_one_active_per_org
  on public.camp_years (org_id)
  where status = 'active';
