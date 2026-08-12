-- PLA-1021: member_tag_assignments.tag_id and member_group_members.group_id
-- reference member_tags/member_groups by id alone, with no check that the
-- referenced row belongs to the same org as the assignment/membership row.
-- RLS hides a mismatched row from the wrong tenant on SELECT, but nothing at
-- the write path (or the schema itself) prevents creating one — a
-- data-integrity gap, not a live read-path leak.
--
-- Fix: composite FK (org_id, tag_id) -> member_tags (org_id, id), and the
-- same shape for member_group_members -> member_groups. Both parent tables
-- need a supporting UNIQUE (org_id, id) for the composite FK to reference.
--
-- Audited via Supabase MCP execute_sql before writing this migration — zero
-- existing violations for either pair, so both FKs are added directly rather
-- than needing an orphan-reconciliation step first:
--   SELECT count(*) FROM member_tag_assignments a JOIN member_tags t ON t.id = a.tag_id
--     WHERE a.org_id IS DISTINCT FROM t.org_id;               -- 0
--   SELECT count(*) FROM member_group_members m JOIN member_groups g ON g.id = m.group_id
--     WHERE m.org_id IS DISTINCT FROM g.org_id;                -- 0
--
-- This file is listed in --exclude-path in .github/workflows/lint-postgres-migrations.yml
-- for the same reason as 20260803240000_member_tags_org_scoped_unique.sql:
--   * disallowed-unique-constraint — Squawk's fix (CREATE INDEX CONCURRENTLY
--     then ADD CONSTRAINT ... USING INDEX) needs CONCURRENTLY outside a
--     transaction, which Supabase's per-file transaction wrapping precludes.
--   * constraint-missing-not-valid does NOT apply here for the UNIQUE adds —
--     Postgres has no NOT VALID form for UNIQUE, only CHECK and FOREIGN KEY.
--     It's satisfied for the two FK adds below via NOT VALID; VALIDATE runs
--     in the next migration (Supabase wraps each file in one transaction, so
--     validating in the same file would hold the ADD CONSTRAINT lock for the
--     whole transaction and negate the point of NOT VALID).

SET lock_timeout = '5s';
SET statement_timeout = '2min';

ALTER TABLE public.member_tags
  ADD CONSTRAINT member_tags_org_id_id_key UNIQUE (org_id, id);

ALTER TABLE public.member_tag_assignments
  DROP CONSTRAINT member_tag_assignments_tag_id_fkey,
  ADD CONSTRAINT member_tag_assignments_org_id_tag_id_fkey
    FOREIGN KEY (org_id, tag_id) REFERENCES public.member_tags (org_id, id)
    ON DELETE CASCADE
    NOT VALID;

ALTER TABLE public.member_groups
  ADD CONSTRAINT member_groups_org_id_id_key UNIQUE (org_id, id);

ALTER TABLE public.member_group_members
  DROP CONSTRAINT member_group_members_group_id_fkey,
  ADD CONSTRAINT member_group_members_org_id_group_id_fkey
    FOREIGN KEY (org_id, group_id) REFERENCES public.member_groups (org_id, id)
    ON DELETE CASCADE
    NOT VALID;
