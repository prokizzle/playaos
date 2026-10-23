-- Default-off cutover control. No member data is rewritten and no freeze is activated.
-- Operational rollback is set_write_freeze(false), not removal of member data/policies.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
CREATE SCHEMA IF NOT EXISTS waffles_maintenance;
REVOKE ALL ON SCHEMA waffles_maintenance FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS waffles_maintenance.write_freeze (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL DEFAULT false
);
REVOKE ALL ON waffles_maintenance.write_freeze FROM PUBLIC, anon, authenticated, service_role;
INSERT INTO waffles_maintenance.write_freeze (singleton) VALUES (true) ON CONFLICT (singleton) DO NOTHING;

CREATE FUNCTION waffles_maintenance.assert_writes_allowed()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  request_role text := auth.role();
  connection_role text := current_setting('role', true);
  frozen boolean;
BEGIN
  -- Provider/system requests must still have an explicitly assigned owner.
  IF connection_role = 'service_role'
     OR (request_role = 'service_role' AND connection_role NOT IN ('anon', 'authenticated')) THEN
    RETURN;
  END IF;
  IF connection_role IN ('anon', 'authenticated')
     OR request_role IN ('anon', 'authenticated')
     OR session_user IN ('supabase_auth_admin', 'supabase_storage_admin') THEN
    -- SHARE, not KEY SHARE: changing enabled must wait for previous client
    -- transactions. Under repeatable read a stale writer fails serialization.
    SELECT enabled INTO STRICT frozen
    FROM waffles_maintenance.write_freeze WHERE singleton FOR SHARE;
    IF frozen THEN
      RAISE SQLSTATE 'PT503'
        USING MESSAGE = 'Legacy camp writes are temporarily paused for migration.',
              HINT = 'Keep saved edits on this device and use the camp website after maintenance.';
    END IF;
  END IF;
END;
$$;

CREATE FUNCTION waffles_maintenance.guard_statement()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM waffles_maintenance.assert_writes_allowed();
  RETURN NULL;
END;
$$;

-- Auth operational fields (tokens and last-sign-in timestamps) can still change.
-- Account identity changes, signup and deletion must not race the final import.
CREATE FUNCTION waffles_maintenance.guard_identity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM waffles_maintenance.assert_writes_allowed();
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  target record;
BEGIN
  FOR target IN
    SELECT n.nspname, c.relname
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE (n.nspname = 'public' AND c.relkind IN ('r', 'p')
           AND NOT EXISTS (
             SELECT 1 FROM pg_catalog.pg_depend d
             WHERE d.classid = 'pg_catalog.pg_class'::regclass
               AND d.objid = c.oid AND d.deptype = 'e'
           ))
       OR (n.nspname = 'storage' AND c.relname IN ('objects', 'buckets'))
       OR (n.nspname = 'auth' AND c.relname = 'identities')
    ORDER BY n.nspname, c.relname
  LOOP
    EXECUTE format(
      'CREATE TRIGGER legacy_write_freeze BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON %I.%I '
      'FOR EACH STATEMENT EXECUTE FUNCTION waffles_maintenance.guard_statement()',
      target.nspname, target.relname
    );
  END LOOP;
END;
$$;

CREATE TRIGGER legacy_identity_write_freeze
  BEFORE INSERT OR DELETE OR UPDATE OF
    id, email, phone, encrypted_password, raw_user_meta_data, raw_app_meta_data,
    email_confirmed_at, phone_confirmed_at, deleted_at, role, aud, is_super_admin
  ON auth.users
  FOR EACH ROW EXECUTE FUNCTION waffles_maintenance.guard_identity();

CREATE FUNCTION waffles_maintenance.set_write_freeze(requested_freeze boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF requested_freeze THEN
    -- New tables and disabled/replaced triggers must not silently escape the gate.
    IF EXISTS (
      SELECT 1
      FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE ((n.nspname = 'public' AND c.relkind IN ('r', 'p')
              AND NOT EXISTS (
                SELECT 1 FROM pg_catalog.pg_depend d
                WHERE d.classid = 'pg_catalog.pg_class'::regclass
                  AND d.objid = c.oid AND d.deptype = 'e'
              ))
             OR (n.nspname = 'storage' AND c.relname IN ('objects', 'buckets'))
             OR (n.nspname = 'auth' AND c.relname = 'identities'))
        AND NOT EXISTS (
          SELECT 1 FROM pg_catalog.pg_trigger t
          WHERE t.tgrelid = c.oid AND t.tgname = 'legacy_write_freeze'
            AND t.tgfoid = 'waffles_maintenance.guard_statement()'::regprocedure
            AND t.tgtype = 62 AND t.tgenabled IN ('O', 'A')
        )
    ) OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_trigger t
      WHERE t.tgrelid = 'auth.users'::regclass AND t.tgname = 'legacy_identity_write_freeze'
        AND t.tgfoid = 'waffles_maintenance.guard_identity()'::regprocedure
        AND t.tgtype = 31 AND t.tgenabled IN ('O', 'A')
        AND t.tgattr::smallint[] @> ARRAY(
          SELECT a.attnum FROM pg_catalog.pg_attribute a
          WHERE a.attrelid = 'auth.users'::regclass AND a.attname IN (
            'id', 'email', 'phone', 'encrypted_password', 'raw_user_meta_data', 'raw_app_meta_data',
            'email_confirmed_at', 'phone_confirmed_at', 'deleted_at', 'role', 'aud', 'is_super_admin'
          )
        )
    ) THEN
      RAISE EXCEPTION 'Legacy write-freeze trigger coverage is incomplete';
    END IF;
  END IF;
  UPDATE waffles_maintenance.write_freeze SET enabled = requested_freeze WHERE singleton;
  IF NOT FOUND THEN RAISE EXCEPTION 'Legacy write-freeze control is missing'; END IF;
  RETURN requested_freeze;
END;
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA waffles_maintenance FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION waffles_maintenance.set_write_freeze(boolean) IS
  'Operator-only control. Enable after legacy ingress is paused; reconcile continuing system writers separately.';
