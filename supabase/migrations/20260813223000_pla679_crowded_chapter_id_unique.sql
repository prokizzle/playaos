-- PLA-679 review fix (sentry[bot]): the Crowded webhook resolves org per-event via
-- findFirst() on organizations.crowded_chapter_id with no uniqueness guarantee. A
-- duplicate chapter id (import error, bug, manual edit) would let the lookup
-- non-deterministically return the wrong org, misattributing payments and add-on
-- credits. A UNIQUE constraint makes that impossible instead of merely unlikely.
--
-- This file is listed in --exclude-path in .github/workflows/lint-postgres-migrations.yml,
-- for the same two unactionable rules documented in
-- 20260803240000_member_tags_org_scoped_unique.sql:
--   * constraint-missing-not-valid -- Postgres has no NOT VALID form for UNIQUE; the rule
--     only applies to CHECK and FOREIGN KEY constraints.
--   * disallowed-unique-constraint -- its fix is CREATE UNIQUE INDEX CONCURRENTLY followed by
--     ADD CONSTRAINT ... USING INDEX, and CONCURRENTLY cannot run inside a transaction, which
--     is how Supabase applies every migration file (.squawk.toml assume_in_transaction = true).
--
-- No data audit concern: public.organizations is 96 kB / 2 rows in prod, neither with a
-- crowded_chapter_id set (checked 2026-08-13), so the ACCESS EXCLUSIVE lock is momentary and
-- no existing row can violate the new constraint.
SET lock_timeout = '2s';
SET statement_timeout = '2min';

alter table public.organizations
  add constraint organizations_crowded_chapter_id_key unique (crowded_chapter_id);
