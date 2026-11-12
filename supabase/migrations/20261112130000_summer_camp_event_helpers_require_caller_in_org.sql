SET lock_timeout = '2s';
SET statement_timeout = '60s';

-- playa-0i3qp.11.114: summer_camp_event_in_org and summer_camp_event_open_in_org answer only for
-- an org the caller has a profile in.
--
-- Why
--   Both are SECURITY DEFINER (20260930070000) so that summer_camp_events RLS (is_active) cannot
--   filter the event lookup out of the RSVP policies (ADR-061). authenticated holds EXECUTE
--   (20261103120000), and PostgREST exposes them at /rest/v1/rpc. Their bodies take p_org_id from
--   the caller and never look at who is calling, so any signed-in user of any camp could ask
--   "does event <uuid> belong to org <uuid>, and is it open?" about another camp. That is an
--   existence and state oracle across tenants.
--
-- The fix
--   Each body gains
--     AND EXISTS (SELECT 1 FROM public.profiles p
--                 WHERE p.supabase_user_id = public.current_supabase_user_id()
--                   AND p.org_id = p_org_id)
--   the same caller-in-org shape current_is_org_admin uses. The function runs as its owner, so
--   the profiles lookup is not filtered by profiles RLS; the
--   profiles_supabase_user_id_org_id_key unique index serves it.
--
-- Callers
--   Only the three RSVP policies, all TO authenticated, and each already requires
--   org_id = current_org_id():
--   - summer_camp_rsvps_insert_own WITH CHECK: summer_camp_event_open_in_org(event_id, org_id)
--   - summer_camp_rsvps_update_own WITH CHECK: summer_camp_event_in_org(event_id, org_id)
--   - summer_camp_rsvps_admin_all WITH CHECK: summer_camp_event_in_org(event_id, org_id)
--   A caller those policies admit has a profile in org_id (current_profile_id() or
--   current_is_org_admin(org_id) also holds), so the new predicate is already true for them and
--   the policies' outcomes are unchanged. No application code calls either function: no
--   supabase-js .rpc(), dbRls or dbAdmin query. service_role keeps EXECUTE and now gets false (it
--   carries no sub); nothing calls them as service_role, and service_role bypasses RLS.
--
-- Method
--   CREATE OR REPLACE with the same signature, return type, volatility, SECURITY DEFINER and
--   search_path, so the ACL and the policies' pg_depend rows are kept. Guards before: each exists
--   once, is SECURITY DEFINER and is owned by postgres. Post-conditions: still SECURITY DEFINER with
--   search_path = public, pg_temp; the body names current_supabase_user_id(); EXECUTE is exactly
--   authenticated and service_role (anon, PUBLIC and supabase_auth_admin none).
--
-- Locks: CREATE OR REPLACE FUNCTION rewrites the pg_proc row and takes no table lock; a concurrent
-- DDL on the same function makes it wait, bounded by lock_timeout.
--
-- Rollback (hand-run, not a migration): re-run the two CREATE OR REPLACE statements from
-- 20260930070000_pla1270_summer_camp_events_rsvps.sql (lines 112-123 and 133-144).

DO $$
DECLARE
  fn regprocedure;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'public.summer_camp_event_in_org(uuid,uuid)'::regprocedure,
    'public.summer_camp_event_open_in_org(uuid,uuid)'::regprocedure
  ] LOOP
    IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = (SELECT proname FROM pg_proc WHERE oid = fn)) <> 1 THEN
      RAISE EXCEPTION '% has more than one overload', fn;
    END IF;
    IF NOT (SELECT prosecdef FROM pg_proc WHERE oid = fn) THEN
      RAISE EXCEPTION '% is not SECURITY DEFINER', fn;
    END IF;
    IF (SELECT proowner FROM pg_proc WHERE oid = fn) <> 'postgres'::regrole THEN
      RAISE EXCEPTION '% is not owned by postgres', fn;
    END IF;
  END LOOP;
END
$$;

CREATE OR REPLACE FUNCTION public.summer_camp_event_in_org(p_event_id uuid, p_org_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.summer_camp_events e
    WHERE e.id = p_event_id AND e.org_id = p_org_id
  )
  AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.supabase_user_id = public.current_supabase_user_id() AND p.org_id = p_org_id
  );
$$;

CREATE OR REPLACE FUNCTION public.summer_camp_event_open_in_org(p_event_id uuid, p_org_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.summer_camp_events e
    WHERE e.id = p_event_id AND e.org_id = p_org_id AND e.is_active
  )
  AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.supabase_user_id = public.current_supabase_user_id() AND p.org_id = p_org_id
  );
$$;

COMMENT ON FUNCTION public.summer_camp_event_in_org(uuid, uuid) IS
  'Whether a summer-camp event belongs to the given org, and the caller has a profile in that org. SECURITY DEFINER so events RLS (is_active) cannot filter it (ADR-061).';
COMMENT ON FUNCTION public.summer_camp_event_open_in_org(uuid, uuid) IS
  'Whether a summer-camp event is active and belongs to the org, and the caller has a profile in that org. SECURITY DEFINER (ADR-061).';

DO $$
DECLARE
  fn regprocedure;
  role_name text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'public.summer_camp_event_in_org(uuid,uuid)'::regprocedure,
    'public.summer_camp_event_open_in_org(uuid,uuid)'::regprocedure
  ] LOOP
    IF NOT (SELECT prosecdef FROM pg_proc WHERE oid = fn) THEN
      RAISE EXCEPTION '% lost SECURITY DEFINER', fn;
    END IF;
    IF NOT coalesce((SELECT proconfig FROM pg_proc WHERE oid = fn) @> ARRAY['search_path=public, pg_temp'], false) THEN
      RAISE EXCEPTION '% does not set search_path = public, pg_temp', fn;
    END IF;
    IF (SELECT prosrc FROM pg_proc WHERE oid = fn) !~ '\mcurrent_supabase_user_id\s*\(' THEN
      RAISE EXCEPTION '% does not check the caller', fn;
    END IF;
    IF EXISTS (
      SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a
      WHERE p.oid = fn AND a.grantee = 0 AND a.privilege_type = 'EXECUTE'
    ) THEN
      RAISE EXCEPTION 'PUBLIC can execute %', fn;
    END IF;
    FOREACH role_name IN ARRAY ARRAY['anon', 'supabase_auth_admin'] LOOP
      IF has_function_privilege(role_name, fn, 'EXECUTE') THEN
        RAISE EXCEPTION '% can execute %', role_name, fn;
      END IF;
    END LOOP;
    FOREACH role_name IN ARRAY ARRAY['authenticated', 'service_role'] LOOP
      IF NOT has_function_privilege(role_name, fn, 'EXECUTE') THEN
        RAISE EXCEPTION '% lost EXECUTE on %', role_name, fn;
      END IF;
    END LOOP;
  END LOOP;
END
$$;
