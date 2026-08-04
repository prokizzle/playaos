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
--     which is how Supabase applies every migration file.
--
-- statement_timeout was 20s on the first attempt and the deploy failed with
-- SQLSTATE 57014 on the DROP CONSTRAINT below, so the migration never applied and
-- every subsequent merge to main retried and failed the same way. The original
-- rationale for 20s -- "member_tags is tens of rows, the index build is
-- sub-millisecond" -- was an unverified assumption and is now known to be wrong in
-- practice. 2min is empirical headroom, not a measured bound.
--
-- Note lock_timeout did NOT fire (that would be 55P03, not 57014), so the statement
-- acquired its locks and then genuinely ran long. If 2min still times out, the cause
-- is not headroom -- suspect lock contention with the pg_cron queue jobs, or a table
-- larger than assumed -- and it should be investigated rather than raised again.
--
-- Keep it a constraint, not a bare unique index: packages/db/src/schema/member-tags-groups.ts
-- declares it with Drizzle's unique(), which maps to a table constraint.

SET lock_timeout = '2s';
SET statement_timeout = '2min';

-- Order is safe either way: UNIQUE(name) is strictly stronger than
-- UNIQUE(org_id, name), so no existing row can collide under the new constraint.
ALTER TABLE public.member_tags DROP CONSTRAINT IF EXISTS member_tags_name_key;

ALTER TABLE public.member_tags
  ADD CONSTRAINT member_tags_org_id_name_key UNIQUE (org_id, name);
