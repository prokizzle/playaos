-- playa-0i3qp.20: close Supabase advisor lints 0010 (security_definer_view) and
-- 0028/0029 (anon/authenticated SECURITY DEFINER function executable).
--
-- Views
--   Views without security_invoker run with their owner's privileges, so RLS on the underlying
--   tables never applies. Every public view was also granted to anon and authenticated by
--   Supabase's default privileges, which exposes it through PostgREST /rest/v1.
--
--   Who reads public views today (audited for this migration):
--   - Portal, platform, API and MCP read them through dbAdmin (privileged role), never through
--     dbRls/rls_client.
--   - apps/wafflecamp and apps/wafflecamp-mobile `.from(<view>)` calls target the frozen legacy
--     waffles database (ADR-120), not this project.
--   - No RLS policy references a view.
--   anon, authenticated and rls_client lose every grant, and service_role keeps SELECT.
--   Exception: four security_invoker views were deliberately granted to authenticated when they
--   were created, with runtime tests that member sessions read them under table RLS. They keep
--   authenticated SELECT (rls_client inherits it); anon still loses it:
--     event_daily_headcount, event_participation_summary (20261101* event reporting),
--     event_shift_coverage_summary (20261101040000/20261101130000),
--     member_current_year.
--   A future browser-facing view must be security_invoker and granted explicitly.
--
--   Extension-owned views (pg_stat_statements*, hypopg*) are owned by supabase_admin. The
--   migration role cannot change their grants; the REVOKE is attempted and only warns.
--
-- Functions
--   The five RLS predicate helpers are called by policies that apply TO authenticated, so
--   authenticated (and rls_client, which inherits it) keeps EXECUTE. anon and PUBLIC lose it.
--   The two pgaudit event-trigger functions are never called as RPCs; browser roles lose EXECUTE.

-- 1. security_invoker on every non-extension public view.
DO $$
DECLARE
  view_name text;
BEGIN
  FOR view_name IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'v'
      AND NOT EXISTS (
        SELECT 1 FROM pg_depend d
        WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e'
      )
      AND NOT coalesce(c.reloptions @> ARRAY['security_invoker=true'], false)
  LOOP
    EXECUTE format('ALTER VIEW public.%I SET (security_invoker = true)', view_name);
  END LOOP;
END
$$;

-- 2. No browser role reads any public view or materialized view. Extension-owned views
--    (pg_stat_statements*, hypopg*) are included: they only get the REVOKE, which warns rather
--    than fails when the migration role lacks grant rights on them.
DO $$
DECLARE
  rel record;
BEGIN
  FOR rel IN
    SELECT c.relname,
      EXISTS (
        SELECT 1 FROM pg_depend d
        WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e'
      ) AS extension_owned
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('v', 'm')
  LOOP
    BEGIN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated, rls_client', rel.relname);
      IF NOT rel.extension_owned THEN
        EXECUTE format('GRANT SELECT ON TABLE public.%I TO service_role', rel.relname);
      END IF;
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'could not change grants on public.%: %', rel.relname, SQLERRM;
    END;
  END LOOP;
END
$$;

-- Deliberate browser views (see header): restore authenticated SELECT.
GRANT SELECT ON public.event_daily_headcount TO authenticated;
GRANT SELECT ON public.event_participation_summary TO authenticated;
GRANT SELECT ON public.event_shift_coverage_summary TO authenticated;
GRANT SELECT ON public.member_current_year TO authenticated;

-- 3. RLS predicate helpers: authenticated only.
REVOKE EXECUTE ON FUNCTION public.current_is_org_admin(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.current_profile_ids_in_org(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.current_profile_can_read_event_requirements(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.summer_camp_event_in_org(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.summer_camp_event_open_in_org(uuid, uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.current_is_org_admin(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_profile_ids_in_org(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_profile_can_read_event_requirements(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.summer_camp_event_in_org(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.summer_camp_event_open_in_org(uuid, uuid) TO authenticated, service_role;

-- 4. pgaudit event-trigger functions: present only where the extension put them in public.
DO $$
DECLARE
  fn regprocedure;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    to_regprocedure('public.pgaudit_ddl_command_end()'),
    to_regprocedure('public.pgaudit_sql_drop()')
  ]
  LOOP
    CONTINUE WHEN fn IS NULL;
    BEGIN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn);
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'could not revoke EXECUTE on %: %', fn, SQLERRM;
    END;
  END LOOP;
END
$$;
