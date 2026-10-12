-- PLA-1374: PUBLIC revocation alone leaves Supabase's explicit browser grants intact.
SET lock_timeout = '2s';
SET statement_timeout = '20s';

DO $$
DECLARE
  target record;
BEGIN
  FOR target IN
    SELECT p.oid::regprocedure AS signature
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef
      -- These predicates support browser RLS and never act on behalf of another user.
      AND p.oid NOT IN (
        'public.current_is_org_admin(uuid)'::regprocedure,
        'public.current_profile_ids_in_org(uuid)'::regprocedure,
        'public.summer_camp_event_in_org(uuid,uuid)'::regprocedure,
        'public.summer_camp_event_open_in_org(uuid,uuid)'::regprocedure
      )
      -- Extension-owned routines remain managed by their extension, not application grant migrations.
      -- The runtime guard still audits them; only pgaudit event triggers are exempt there.
      AND NOT EXISTS (
        SELECT 1 FROM pg_depend d
        WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'
      )
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', target.signature);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', target.signature);
  END LOOP;
END;
$$;

-- Do not change defaults for all invoker functions: new SECURITY DEFINER functions
-- must declare grants explicitly, and the runtime catalog guard rejects accidental exposure.
