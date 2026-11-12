SET lock_timeout = '2s';
SET statement_timeout = '60s';

-- playa-0i3qp.11.114 batch 0: browser roles lose TRUNCATE, REFERENCES and TRIGGER on every
-- public relation, now and for future tables.
--
-- Why these three first
--   Supabase's default privileges (20260420072325_remote_schema.sql, ALTER DEFAULT PRIVILEGES
--   FOR ROLE postgres ... GRANT ALL ON TABLES TO anon / authenticated) gave both browser roles
--   every table privilege. RLS is enabled on all public tables, but RLS only filters SELECT,
--   INSERT, UPDATE and DELETE. TRUNCATE empties a table without consulting any policy.
--   REFERENCES lets a role declare a foreign key to the table. TRIGGER lets a role attach a
--   trigger to it. The grant alone decides all three, and no application path uses them: every
--   writer is dbAdmin (privileged), and dbRls/rls_client and supabase-js only read and write rows.
--
-- What this changes
--   1. REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM anon, authenticated.
--      ON ALL TABLES covers ordinary and partitioned tables, views, materialized views and
--      foreign tables. That is intended. Views already lost every browser grant in
--      20261103120000 except authenticated SELECT on four security_invoker views, which this
--      leaves alone. For a view, TRUNCATE/REFERENCES/TRIGGER are never meaningful to a browser.
--   2. ALTER DEFAULT PRIVILEGES FOR ROLE postgres, the role that owns the public tables and runs
--      migrations, so tables created later are not granted the three to anon or authenticated.
--      Tables created by any other role are not covered by that default. The test:rls privilege
--      matrix (added to scripts/test-rls.sh) catches one that regains them.
--   rls_client holds no direct table grant. It inherits anon's and authenticated's privileges
--   (20260513220700: GRANT anon TO rls_client; GRANT authenticated TO rls_client), so it loses
--   the three with them. The post-condition checks rls_client explicitly.
--   Unchanged: SELECT, INSERT, UPDATE, DELETE (later batches, per table), service_role,
--   postgres, sequences and functions.
--
-- Extension-owned relations are owned by supabase_admin. The migration role cannot change their
-- grants, so the REVOKE only warns for them, as in 20261103120000. The post-condition skips them
-- and the migration names them in a NOTICE. In prod (checked 2026-11-12) that NOTICE names exactly
-- two views, hypopg_hidden_indexes and hypopg_list_indexes, where TRUNCATE has no effect.
-- pg_stat_statements lives in the extensions schema there, not in public.
--
-- Locks (measured on the local stack, Postgres 17, 2026-11-12, with this body inside BEGIN/ROLLBACK)
--   GRANT and REVOKE rewrite each relation's pg_class row (relacl). They do not rewrite or scan
--   any table. pg_locks for the migrating backend shows no lock on any public relation, only
--   ACCESS SHARE on the catalogs it reads, plus graphql.seq_schema_version, which pg_graphql's
--   ddl_command_end event trigger bumps.
--   With another session holding ROW EXCLUSIVE, ACCESS SHARE, SHARE ROW EXCLUSIVE or ACCESS
--   EXCLUSIVE on public.shifts, public.profiles and public.document_signatures, the whole body
--   finished in about 0.1s without waiting.
--   The one thing it waits on is an uncommitted DDL that has rewritten the same pg_class row
--   (an open ALTER TABLE ADD COLUMN on public.shifts): the REVOKE waits on that row's tuple lock,
--   and lock_timeout cancels it after 2s ("while updating tuple ... in relation pg_class"). The
--   migration then fails whole and changes nothing.
--   Until commit, the updated pg_class rows block DDL on those tables, not reads or writes; the
--   transaction lasts about 0.1s.

-- Rollback (hand-run, not a migration):
--   GRANT TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public TO anon, authenticated;
--   ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
--     GRANT TRUNCATE, REFERENCES, TRIGGER ON TABLES TO anon, authenticated;

REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLES FROM anon, authenticated;

DO $$
DECLARE
  leaked text;
  skipped text;
  default_leak text;
BEGIN
  SELECT string_agg(format('%s (%s)', c.relname, r.role_name), ', ' ORDER BY c.relname, r.role_name)
  INTO leaked
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  CROSS JOIN (VALUES ('anon'), ('authenticated'), ('rls_client')) AS r(role_name)
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
    AND NOT EXISTS (
      SELECT 1 FROM pg_depend d
      WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e'
    )
    AND has_table_privilege(r.role_name, c.oid, 'TRUNCATE, REFERENCES, TRIGGER');

  IF leaked IS NOT NULL THEN
    RAISE EXCEPTION 'browser roles still hold TRUNCATE, REFERENCES or TRIGGER on: %', leaked;
  END IF;

  SELECT string_agg(DISTINCT grantee.rolname, ', ')
  INTO default_leak
  FROM pg_default_acl da
  JOIN pg_namespace n ON n.oid = da.defaclnamespace
  CROSS JOIN LATERAL aclexplode(da.defaclacl) AS acl
  JOIN pg_roles grantee ON grantee.oid = acl.grantee
  WHERE n.nspname = 'public'
    AND da.defaclobjtype = 'r'
    AND da.defaclrole = 'postgres'::regrole
    AND grantee.rolname IN ('anon', 'authenticated')
    AND acl.privilege_type IN ('TRUNCATE', 'REFERENCES', 'TRIGGER');

  IF default_leak IS NOT NULL THEN
    RAISE EXCEPTION 'postgres default privileges still grant TRUNCATE, REFERENCES or TRIGGER to: %', default_leak;
  END IF;

  SELECT string_agg(c.relname, ', ' ORDER BY c.relname)
  INTO skipped
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
    AND EXISTS (
      SELECT 1 FROM pg_depend d
      WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e'
    );

  IF skipped IS NOT NULL THEN
    RAISE NOTICE 'extension-owned relations left as they are: %', skipped;
  END IF;
END
$$;
