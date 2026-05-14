-- PLA-326: Provision the restricted Postgres role used by the RLS-aware
-- Drizzle client (`dbRls`). The role is granted `anon` and `authenticated`
-- so policies scoped `TO authenticated` apply when an authenticated
-- transaction runs `SET LOCAL role authenticated`.
--
-- This role MUST NOT have BYPASSRLS or SUPERUSER. The placeholder password
-- below is for local dev only — production rotates it via the Supabase
-- dashboard before merging.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rls_client') THEN
    CREATE ROLE rls_client WITH LOGIN PASSWORD 'CHANGE_ME_LOCAL_DEV';
  END IF;
END
$$;

GRANT anon TO rls_client;
GRANT authenticated TO rls_client;

-- Ensure rls_client can connect and SET ROLE to authenticated.
-- Use current_database() so the grant works regardless of the DB name
-- (local Supabase is `postgres`, but other envs may differ).
DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO rls_client', current_database());
END
$$;
GRANT USAGE ON SCHEMA public TO rls_client;
