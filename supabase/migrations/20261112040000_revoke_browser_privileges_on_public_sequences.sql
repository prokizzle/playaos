SET lock_timeout = '2s';
SET statement_timeout = '60s';

-- playa-0i3qp.11.114 sequence batch: browser roles lose every privilege on public sequences,
-- now and for future sequences.
--
-- Supabase's default privileges (20260420072325_remote_schema.sql, ALTER DEFAULT PRIVILEGES FOR
-- ROLE postgres ... GRANT ALL ON SEQUENCES TO anon / authenticated) gave both browser roles
-- USAGE, SELECT and UPDATE on every new public sequence. RLS does not apply to sequences, so
-- the grant alone decides whether a browser role can call nextval, currval or setval.
--
-- Today that is one sequence: shifts_public_code_seq (20260810080000), the default of
-- shifts.public_code. A browser setval could rewind it, and future shifts would then reuse
-- public codes. legacy_annual_write_audit_id_seq was already revoked from every role
-- (20261111100000).
--
-- Who uses the sequence: only the column default, evaluated by the role that inserts the shift.
-- Every shifts insert runs through dbAdmin (packages/db/src/queries/shifts.ts,
-- packages/portal-data/src/shifts/admin-operations.ts, apps/portal admin shift actions). No dbRls
-- path inserts shifts, and shifts has no INSERT policy, so a browser-role insert is already
-- refused by RLS before the default would need nextval.
-- The one anon-key shifts insert in the repo, apps/wafflecamp/src/lib/playaos/domains/
-- shifts-legacy-writes.ts, is dead in prod: the waffles-admin Vercel project (keys listed
-- 2026-11-11) has PLAYAOS_BACKEND and PLAYAOS_API_* in production and no SUPABASE_URL or
-- NEXT_PUBLIC_SUPABASE_URL key, so its legacy Supabase client has no database to reach.
--
-- rls_client holds no direct grant and inherits anon's and authenticated's
-- (20260513220700), so it loses them too. service_role and postgres are unchanged.
--
-- Locks (measured on the local stack, 2026-11-12): REVOKE rewrites each sequence's pg_class row
-- (relacl) and takes no lock on any public relation. With another session holding ROW EXCLUSIVE on
-- public.shifts and an uncommitted nextval on the sequence, the body finished in about 0.1s. As in
-- the batch 0 migration, only an uncommitted DDL on the same pg_class row makes it wait, bounded by
-- lock_timeout.
--
-- Rollback (hand-run, not a migration):
--   GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;
--   ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
--     GRANT ALL ON SEQUENCES TO anon, authenticated;

REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM anon, authenticated;

DO $$
DECLARE
  leaked text;
  default_leak text;
BEGIN
  SELECT string_agg(format('%s (%s)', c.relname, r.role_name), ', ' ORDER BY c.relname, r.role_name)
  INTO leaked
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  CROSS JOIN (VALUES ('anon'), ('authenticated'), ('rls_client')) AS r(role_name)
  WHERE n.nspname = 'public'
    AND c.relkind = 'S'
    AND NOT EXISTS (
      SELECT 1 FROM pg_depend d
      WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e'
    )
    AND has_sequence_privilege(r.role_name, c.oid, 'USAGE, SELECT, UPDATE');

  IF leaked IS NOT NULL THEN
    RAISE EXCEPTION 'browser roles still hold a privilege on sequences: %', leaked;
  END IF;

  SELECT string_agg(DISTINCT grantee.rolname, ', ')
  INTO default_leak
  FROM pg_default_acl da
  JOIN pg_namespace n ON n.oid = da.defaclnamespace
  CROSS JOIN LATERAL aclexplode(da.defaclacl) AS acl
  JOIN pg_roles grantee ON grantee.oid = acl.grantee
  WHERE n.nspname = 'public'
    AND da.defaclobjtype = 'S'
    AND da.defaclrole = 'postgres'::regrole
    AND grantee.rolname IN ('anon', 'authenticated');

  IF default_leak IS NOT NULL THEN
    RAISE EXCEPTION 'postgres default privileges still grant sequence privileges to: %', default_leak;
  END IF;
END
$$;
