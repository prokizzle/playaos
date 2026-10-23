-- Preserve operational Auth writes while keeping identity changes frozen.
-- Do not reset an already applied 00302 or change the operator's freeze state.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE OR REPLACE FUNCTION waffles_maintenance.guard_identity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  protected_columns text[];
BEGIN
  IF TG_OP = 'UPDATE' THEN
    protected_columns := CASE TG_TABLE_NAME WHEN 'users' THEN ARRAY[
      'id', 'email', 'phone', 'encrypted_password', 'raw_user_meta_data', 'raw_app_meta_data',
      'email_confirmed_at', 'phone_confirmed_at', 'deleted_at', 'role', 'aud', 'is_super_admin'
    ] ELSE ARRAY['id', 'user_id', 'identity_data', 'provider', 'provider_id'] END;
    IF NOT EXISTS (
      SELECT 1 FROM unnest(protected_columns) AS field(name)
      WHERE to_jsonb(NEW) -> field.name IS DISTINCT FROM to_jsonb(OLD) -> field.name
    ) THEN
      RETURN NEW;
    END IF;
  END IF;
  PERFORM waffles_maintenance.assert_writes_allowed();
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER legacy_write_freeze
  BEFORE INSERT OR DELETE OR UPDATE OF id, user_id, identity_data, provider, provider_id
  ON auth.identities
  FOR EACH ROW EXECUTE FUNCTION waffles_maintenance.guard_identity();

CREATE TRIGGER legacy_identity_truncate_freeze BEFORE TRUNCATE ON auth.users
  FOR EACH STATEMENT EXECUTE FUNCTION waffles_maintenance.guard_statement();
CREATE TRIGGER legacy_identity_truncate_freeze BEFORE TRUNCATE ON auth.identities
  FOR EACH STATEMENT EXECUTE FUNCTION waffles_maintenance.guard_statement();

CREATE OR REPLACE FUNCTION waffles_maintenance.set_write_freeze(requested_freeze boolean)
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
             )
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
    ) OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_trigger t
      WHERE t.tgrelid = 'auth.identities'::regclass AND t.tgname = 'legacy_write_freeze'
        AND t.tgfoid = 'waffles_maintenance.guard_identity()'::regprocedure
        AND t.tgtype = 31 AND t.tgenabled IN ('O', 'A')
        AND t.tgattr::smallint[] @> ARRAY(
          SELECT a.attnum FROM pg_catalog.pg_attribute a
          WHERE a.attrelid = 'auth.identities'::regclass
            AND a.attname IN ('id', 'user_id', 'identity_data', 'provider', 'provider_id')
        )
    ) OR EXISTS (
      SELECT 1 FROM (VALUES ('auth.users'::regclass), ('auth.identities'::regclass)) AS identity_table(oid)
      WHERE NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_trigger t
        WHERE t.tgrelid = identity_table.oid AND t.tgname = 'legacy_identity_truncate_freeze'
          AND t.tgfoid = 'waffles_maintenance.guard_statement()'::regprocedure
          AND t.tgtype = 34 AND t.tgenabled IN ('O', 'A')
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
