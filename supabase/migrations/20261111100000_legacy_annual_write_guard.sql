-- playa-0i3qp.11.5.10 merge 1: audit every unsanctioned write to the legacy annual tables.
--
-- Live on merge: creates public.legacy_annual_write_audit, public.log_legacy_annual_write() and
-- two row triggers on each of public.member_camp_years and public.camp_years: AFTER INSERT OR
-- UPDATE, and BEFORE DELETE.
--
-- ADR-132: event participation is the authority; member_camp_years and camp_years are a
-- temporary derived mirror. The sanctioned writers set the transaction-local GUC
-- playaos.legacy_mirror = 'on' (flagLegacyMirrorWrite in @playa-os/db): writeAnnualMirror and
-- setAttendedYears, the camp-year lifecycle (including rollover_year_into_event inside its
-- transaction), the platform migration importer, accounts merge and account deletion.
--
-- LOG mode only. A write without the flag still succeeds; the trigger records one audit row per
-- row written. Merge 2 replaces the log with a reject once the audit table shows no unexpected
-- source. Expected audit source until then: the legacy public.rollover_year wrapper, left
-- unflagged on purpose so any caller shows up here.
--
-- INSERT and UPDATE are logged AFTER the row is written. A BEFORE INSERT trigger fires before
-- ON CONFLICT is resolved: an unflagged upsert would log an INSERT that never persists as well
-- as the UPDATE, and ON CONFLICT DO NOTHING would log an INSERT with no write. AFTER row
-- triggers fire only for rows actually inserted or updated.
--
-- DELETE is logged BEFORE, for cascade detection. A DELETE fired by a foreign-key action
-- (profiles -> member_camp_years ON DELETE CASCADE, the only RI action into either table) runs
-- inside the RI trigger, so a BEFORE row trigger sees pg_trigger_depth() = 2 and skips it. The
-- child's AFTER row triggers are queued on the outer statement and run at depth 1, where a
-- cascade and a direct delete look the same. No RI action into either table inserts or updates
-- (no SET NULL, SET DEFAULT or ON UPDATE CASCADE), so the AFTER trigger needs no such check.
--
-- Both triggers are named zz_ so they fire last among the table's triggers of the same timing.
-- The BEFORE DELETE one then logs only a row no other BEFORE trigger has skipped. Merge 2's
-- REJECT can raise from either timing: an exception in an AFTER row trigger still aborts the
-- statement and rolls back its writes.
--
-- LOG mode never breaks the write it observes: any audit failure becomes a WARNING and the
-- write lands. The audit INSERT cannot wait either. The audit block first takes the audit
-- table's ROW EXCLUSIVE lock (the one INSERT needs) with NOWAIT, so a table locked by someone
-- else raises lock_not_available (55P03) at once, which WHEN OTHERS catches. A per-row timeout
-- would not do: each row of a 500-row unflagged batch would wait it out in turn. Once this
-- transaction holds the lock, the LOCK is a no-op for the rows after it. No session setting
-- changes, so there is nothing to restore. query_canceled (57014) is deliberately not caught:
-- WHEN OTHERS excludes it, and catching it would also swallow a genuine user cancel or
-- statement_timeout of the original statement.
--
-- logged_at is clock_timestamp(), not now(): now() is the transaction start, so a transaction
-- opened before a deploy that writes after it would otherwise sort before the deploy.
--
-- The audit row records the table, operation, org, row key and caller. It never stores row
-- payload. db_user is the effective role (SET ROLE, as PostgREST does) or else the session user;
-- the function is SECURITY DEFINER, so current_user inside it is always the owner.
--
-- Access: RLS on with no policy, and no grant to anon, authenticated or rls_client. Only
-- service_role can read it. The trigger function writes it as its owner.
--
-- Rollback (no data loss beyond the audit rows; export them first if they are still needed):
--   DROP TRIGGER zz_legacy_annual_write_audit ON public.member_camp_years;
--   DROP TRIGGER zz_legacy_annual_write_audit ON public.camp_years;
--   DROP TRIGGER zz_legacy_annual_delete_audit ON public.member_camp_years;
--   DROP TRIGGER zz_legacy_annual_delete_audit ON public.camp_years;
--   DROP FUNCTION public.log_legacy_annual_write();
--   DROP TABLE public.legacy_annual_write_audit;

SET lock_timeout = '2s';
SET statement_timeout = '30s';

CREATE TABLE public.legacy_annual_write_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  table_name text NOT NULL CHECK (table_name IN ('camp_years', 'member_camp_years')),
  op text NOT NULL CHECK (op IN ('INSERT', 'UPDATE', 'DELETE')),
  org_id uuid,
  row_key text NOT NULL,
  db_user text NOT NULL,
  application_name text,
  trigger_depth integer NOT NULL,
  txid bigint NOT NULL,
  logged_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE public.legacy_annual_write_audit ENABLE ROW LEVEL SECURITY;
-- service_role too: the schema's default privileges grant it ALL, and it only needs to read.
REVOKE ALL ON TABLE public.legacy_annual_write_audit FROM PUBLIC, anon, authenticated, rls_client, service_role;
REVOKE ALL ON SEQUENCE public.legacy_annual_write_audit_id_seq FROM PUBLIC, anon, authenticated, rls_client, service_role;
GRANT SELECT ON TABLE public.legacy_annual_write_audit TO service_role;

COMMENT ON TABLE public.legacy_annual_write_audit IS
  'One row per write to member_camp_years or camp_years made without playaos.legacy_mirror = on (playa-0i3qp.11.5.10, ADR-132). Row key and caller only, never row payload. Server-only.';

CREATE FUNCTION public.log_legacy_annual_write() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  written jsonb;
BEGIN
  -- Never alter or skip the row: return it unchanged on every path (AFTER ignores the value).
  IF current_setting('playaos.legacy_mirror', true) = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  -- A foreign-key cascade runs inside the RI trigger, one level down.
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;
  -- LOG mode must never break the write it observes: any audit failure becomes a WARNING, and a
  -- locked audit table fails fast (55P03) instead of waiting. See the header for why 57014 is not caught.
  BEGIN
    LOCK TABLE public.legacy_annual_write_audit IN ROW EXCLUSIVE MODE NOWAIT;
    written := to_jsonb(CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END);
    INSERT INTO public.legacy_annual_write_audit
      (table_name, op, org_id, row_key, db_user, application_name, trigger_depth, txid)
    VALUES (
      TG_TABLE_NAME,
      TG_OP,
      (written ->> 'org_id')::uuid,
      coalesce(CASE TG_TABLE_NAME WHEN 'camp_years' THEN written ->> 'year' ELSE written ->> 'id' END, ''),
      coalesce(nullif(current_setting('role', true), 'none'), session_user),
      current_setting('application_name', true),
      pg_trigger_depth(),
      txid_current()
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'legacy_annual_write_audit: % % not logged: % (%)', TG_OP, TG_TABLE_NAME, SQLERRM, SQLSTATE;
  END;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;

REVOKE ALL ON FUNCTION public.log_legacy_annual_write() FROM PUBLIC, anon, authenticated, rls_client;

CREATE TRIGGER zz_legacy_annual_write_audit
  AFTER INSERT OR UPDATE ON public.member_camp_years
  FOR EACH ROW EXECUTE FUNCTION public.log_legacy_annual_write();

CREATE TRIGGER zz_legacy_annual_delete_audit
  BEFORE DELETE ON public.member_camp_years
  FOR EACH ROW EXECUTE FUNCTION public.log_legacy_annual_write();

CREATE TRIGGER zz_legacy_annual_write_audit
  AFTER INSERT OR UPDATE ON public.camp_years
  FOR EACH ROW EXECUTE FUNCTION public.log_legacy_annual_write();

CREATE TRIGGER zz_legacy_annual_delete_audit
  BEFORE DELETE ON public.camp_years
  FOR EACH ROW EXECUTE FUNCTION public.log_legacy_annual_write();
