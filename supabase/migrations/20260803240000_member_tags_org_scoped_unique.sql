-- Scope member_tags uniqueness to (org_id, name) for multi-tenancy.
-- Prod/main had a global UNIQUE(name) which blocked the same tag name across orgs.
--
-- This file is listed in --exclude-path in .github/workflows/lint-postgres-migrations.yml
-- (Squawk has no inline per-statement ignore in the version we pin). The two rules it
-- would raise are both unactionable here:
--   * constraint-missing-not-valid — Postgres has no NOT VALID form for UNIQUE; the
--     rule only applies to CHECK and FOREIGN KEY constraints.
--   * disallowed-unique-constraint — its fix is CREATE INDEX CONCURRENTLY followed by
--     ADD CONSTRAINT ... USING INDEX, and CONCURRENTLY cannot run inside a transaction,
--     which is how Supabase applies every migration file. The ACCESS EXCLUSIVE lock is
--     acceptable because member_tags holds one row per tag per org (tens of rows
--     repo-wide), so the index build is sub-millisecond, and lock_timeout below caps
--     the blast radius if it is ever contended.
--
-- Keep it a constraint, not a bare unique index: packages/db/src/schema/member-tags-groups.ts
-- declares it with Drizzle's unique(), which maps to a table constraint.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

-- Order is safe either way: UNIQUE(name) is strictly stronger than
-- UNIQUE(org_id, name), so no existing row can collide under the new constraint.
ALTER TABLE public.member_tags DROP CONSTRAINT IF EXISTS member_tags_name_key;

ALTER TABLE public.member_tags
  ADD CONSTRAINT member_tags_org_id_name_key UNIQUE (org_id, name);
