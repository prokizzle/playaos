-- Scope kitchen_daily_notes uniqueness to (org_id, year, date) for multi-tenancy.
-- Prod/main had a global UNIQUE(year, date), so only one org in the whole system could hold a
-- kitchen note for any given date.
--
-- Scope of the impact, stated precisely: updateDailyNotes in
-- apps/portal/src/app/admin/kitchen/actions.ts is currently unreachable from the UI -- it has no
-- callers, and the menu-planning client renders notes read-only. So the workaround error
-- "Kitchen notes for this date are held by another org" never actually shipped to a user. What is
-- real today is that any direct, API, or seed insert for a second org fails, and the defect
-- becomes user-visible the moment that form is wired up. The cross-tenant read the workaround
-- needed is removed alongside this migration.
--
-- This file is listed in --exclude-path in .github/workflows/lint-postgres-migrations.yml, for the
-- same two unactionable rules documented in 20260803240000_member_tags_org_scoped_unique.sql:
--   * constraint-missing-not-valid — Postgres has no NOT VALID form for UNIQUE; the rule only
--     applies to CHECK and FOREIGN KEY constraints.
--   * disallowed-unique-constraint — its fix is CREATE UNIQUE INDEX CONCURRENTLY followed by
--     ADD CONSTRAINT ... USING INDEX, and CONCURRENTLY cannot run inside a transaction, which is
--     how Supabase applies every migration file (.squawk.toml sets assume_in_transaction = true).
--
-- No data audit is required: UNIQUE(year, date) is strictly stronger than
-- UNIQUE(org_id, year, date), so no existing row can collide under the new constraint. Verified
-- against prod on 2026-08-04 -- public.kitchen_daily_notes is 48 kB / 0 rows / 0 distinct orgs.
--
-- On the timeouts, correcting the record from PLA-1027. That incident blamed a 20s
-- statement_timeout and "fixed" it by raising to 2min. Prod's statement_timeout is already
-- 120000ms from the configuration file, with no role-level override -- so both that SET and the
-- one below are no-ops against the platform default, and the member_tags migration applied when
-- the lock contention cleared, not because of the number. The value is kept here only so the
-- intent is explicit if the platform default ever changes; it buys nothing today. Do not treat it
-- as headroom.
--
-- lock_timeout is the guard that actually does work: at 2s a contended run fails fast with 55P03
-- instead of burning the full statement_timeout and stalling the deploy. If this migration does
-- fail, capture pg_stat_activity during the failure -- that is the evidence PLA-1027 was never
-- able to collect, and raising a timeout again will not substitute for it.
--
-- Plain SET, not SET LOCAL, matching every other migration in this directory. SET LOCAL would
-- scope these to the transaction and avoid leaking them into sibling migrations applied over the
-- same push connection, which is the tidier semantic -- but it only behaves that way if Supabase
-- wraps each migration file in a transaction, and that is an assumption this repo asserts
-- (.squawk.toml assume_in_transaction = true) without anything here proving it. If it is wrong,
-- SET LOCAL degrades to a no-op warning and leaves lock_timeout at the prod default of 0, meaning
-- an indefinite lock wait -- a worse version of the failure this file is trying to avoid.
-- PLA-1027 was caused by shipping an unverified assumption about timeouts; not repeating that on
-- an unverified assumption about transaction scoping. The leak is pre-existing and repo-wide, and
-- worth fixing deliberately once someone confirms the wrapping.
--
-- Keep it a constraint, not a bare unique index: packages/db/src/schema/kitchen.ts declares it with
-- Drizzle's unique(), which maps to a table constraint.

SET lock_timeout = '2s';
SET statement_timeout = '2min';

ALTER TABLE public.kitchen_daily_notes
  DROP CONSTRAINT IF EXISTS kitchen_daily_notes_year_date_key;

ALTER TABLE public.kitchen_daily_notes
  ADD CONSTRAINT kitchen_daily_notes_org_id_year_date_key UNIQUE (org_id, year, date);
