-- playa-0i3qp.11.5.10 merge 2: reject every unsanctioned write to the legacy annual tables.
--
-- Ships only after the merge-2 gate on prod audit data: public.legacy_annual_write_audit shows no
-- source other than the expected one, the legacy public.rollover_year wrapper, which this
-- migration drops.
--
-- public.log_legacy_annual_write() (20261111100000) switches from LOG to REJECT. Its four triggers
-- stay as they are: AFTER INSERT OR UPDATE and BEFORE DELETE on member_camp_years and camp_years.
-- The two skips are unchanged:
-- - playaos.legacy_mirror = 'on' (flagLegacyMirrorWrite, the sanctioned writers) passes the row;
-- - a DELETE at pg_trigger_depth() > 1, the profiles -> member_camp_years ON DELETE CASCADE,
--   passes the row.
-- Every other write raises LEGACY_ANNUAL_WRITE_REJECTED (SQLSTATE P0001). An exception in an
-- AFTER row trigger aborts the statement and rolls back all of its rows, so a multi-row write
-- lands whole or not at all.
--
-- A reject writes no audit row: the INSERT would roll back with the transaction the reject
-- aborts. The audit table stays, read-only history of the LOG period and the target of rollback
-- (a). The error names the operation and table only, never row payload.
--
-- The function no longer writes anything, so it runs as the caller (SECURITY INVOKER).
-- CREATE OR REPLACE keeps its ACL: still no EXECUTE for anon, authenticated or rls_client.
--
-- public.rollover_year(uuid, integer, integer) is dropped. No TypeScript calls it: the camp-year
-- lifecycle (packages/portal-data/src/settings/camp-year-lifecycle.ts) chooses the target event
-- with linkYearEvent and calls rollover_year_into_event inside its flagged transaction. The
-- wrapper never set the flag, so under REJECT its camp_years insert would fail anyway.
--
-- New camp_years rows need no deferred mapping check. The camp-year lifecycle is the only flagged
-- writer that inserts camp_years (the platform migration importer flags member_camp_years only),
-- and it writes the year's event_migration_mappings row in the same transaction. Existing rows
-- are covered by the runbook preflight.
--
-- Rollback, cheapest first. Neither touches data.
--   (a) Back to LOG mode: re-run the CREATE FUNCTION public.log_legacy_annual_write() block from
--       20261111100000_legacy_annual_write_guard.sql as CREATE OR REPLACE FUNCTION. Unflagged
--       writes succeed again and are audited.
--   (b) No guard at all, under a short lock_timeout so a busy table cannot queue writers behind
--       the DROP:
--         SET lock_timeout = '2s';
--         DROP TRIGGER zz_legacy_annual_write_audit ON public.member_camp_years;
--         DROP TRIGGER zz_legacy_annual_write_audit ON public.camp_years;
--         DROP TRIGGER zz_legacy_annual_delete_audit ON public.member_camp_years;
--         DROP TRIGGER zz_legacy_annual_delete_audit ON public.camp_years;
--   The dropped rollover_year wrapper is not restored: no caller exists. Its last definition is in
--   20261110250000_rollover_year_into_event.sql.

SET lock_timeout = '2s';
SET statement_timeout = '30s';

CREATE OR REPLACE FUNCTION public.log_legacy_annual_write() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
BEGIN
  -- Never alter or skip the row: return it unchanged on every passing path (AFTER ignores the value).
  IF current_setting('playaos.legacy_mirror', true) = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  -- A foreign-key cascade runs inside the RI trigger, one level down.
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'LEGACY_ANNUAL_WRITE_REJECTED: % on public.% outside a sanctioned writer', TG_OP, TG_TABLE_NAME
    USING ERRCODE = 'P0001',
          HINT = 'member_camp_years and camp_years are a derived mirror (ADR-132). Write through a sanctioned writer, which sets playaos.legacy_mirror = on (flagLegacyMirrorWrite).';
END $$;

COMMENT ON FUNCTION public.log_legacy_annual_write() IS
  'REJECT mode (playa-0i3qp.11.5.10 merge 2): raises LEGACY_ANNUAL_WRITE_REJECTED (P0001) for a write to member_camp_years or camp_years made without playaos.legacy_mirror = on, except a foreign-key cascade delete. Writes no audit row.';

DROP FUNCTION public.rollover_year(uuid, integer, integer);
