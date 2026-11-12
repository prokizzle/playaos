SET lock_timeout = '2s';
SET statement_timeout = '60s';

-- playa-0i3qp.11.114 per-view pass: the three event report views lose their authenticated SELECT;
-- member_current_year keeps it and is pinned.
--
-- Prod, checked read-only on 2026-11-12
--   Four public views are granted to a browser role, all owned by postgres, all security_invoker,
--   each with authenticated=r/postgres (granted by 20261103120000, and again for
--   event_daily_headcount by 20261106230000): event_daily_headcount,
--   event_participation_summary, event_shift_coverage_summary and member_current_year. anon holds
--   nothing on any of them. No other public view grants a browser role, except the hypopg views,
--   which are out of scope (below).
--
-- Why the three report views lose authenticated SELECT
--   20261103120000 kept the grant so that member sessions could read them under table RLS. No code
--   does: every reader is the privileged client (dbAdmin):
--   - event_daily_headcount: packages/db/src/queries/event-reports.ts,
--     packages/portal-data/src/sheetdb/unified-export-event.ts,
--     packages/portal-data/src/email/send-kitchen-briefing.ts and
--     apps/portal/src/app/admin/export/export-scope.ts.
--   - event_participation_summary: packages/db/src/queries/event-reports.ts,
--     event-finance-summary.ts and event-logistics.ts.
--   - event_shift_coverage_summary: packages/db/src/queries/event-reports.ts.
--   No dbRls (rls_client) query and no supabase-js .from() in a live app reads them, and no policy
--   references them (supabase/rls-snapshot.json). event_kitchen_ingredient_needs reads
--   event_daily_headcount; it holds no browser grant and is read through dbAdmin
--   (event-reports.ts), so it is unaffected. A browser read was policy-filtered anyway (events_select_admin
--   gives a member no rows), so this removes an unused path rather than any exposure.
--
-- Why member_current_year keeps authenticated SELECT
--   apps/wafflecamp-mobile has supabase-js reads of it (lib/queries/profiles.ts,
--   lib/queries/dashboard.ts). Current source no longer imports them (profile and directory reads go
--   through the member API), but shipped binaries and OTA bundles may still call them, and their
--   fallback on a permission error is not runtime-verified. The view is security_invoker over
--   profiles, member_camp_years and camp_years, where authenticated keeps policy-filtered SELECT
--   (20261112080000, 20261112090000, 20261112100000), so it exposes nothing those tables do not.
--   This migration asserts its grant: authenticated SELECT and nothing else, anon nothing.
--
-- Out of scope: hypopg_list_indexes and hypopg_hidden_indexes are owned by supabase_admin, which
-- granted them to anon and authenticated; the migration role cannot revoke another grantor's
-- grants. Tracked separately with the hypopg and index_advisor extensions.
--
-- service_role and postgres are unchanged. rls_client holds no direct grant and inherits anon and
-- authenticated (20260513220700), so it ends with their union.
--
-- Locks: REVOKE rewrites each view's pg_class row and takes no lock on the view; only an
-- uncommitted DDL on the same view makes it wait, bounded by lock_timeout.
--
-- Rollback (hand-run, not a migration):
--   GRANT SELECT ON public.event_daily_headcount, public.event_participation_summary,
--     public.event_shift_coverage_summary TO authenticated;

DO $$
DECLARE
  r record;
  rel regclass;
  role_name text;
  expected boolean;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('event_daily_headcount', false),
      ('event_participation_summary', false),
      ('event_shift_coverage_summary', false),
      ('member_current_year', true)
    ) AS t(view_name, auth_select)
  LOOP
    rel := to_regclass(format('public.%I', r.view_name));
    IF rel IS NULL OR (SELECT relkind FROM pg_class WHERE oid = rel) <> 'v' THEN
      RAISE EXCEPTION 'public.% is not a view', r.view_name;
    END IF;
    IF NOT coalesce((SELECT reloptions FROM pg_class WHERE oid = rel) @> ARRAY['security_invoker=true'], false) THEN
      RAISE EXCEPTION 'public.% is not security_invoker', r.view_name;
    END IF;

    IF NOT r.auth_select THEN
      EXECUTE format('REVOKE SELECT ON public.%I FROM authenticated', r.view_name);
    END IF;

    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'rls_client'] LOOP
      expected := role_name <> 'anon' AND r.auth_select;
      IF has_table_privilege(role_name, rel, 'SELECT') IS DISTINCT FROM expected THEN
        RAISE EXCEPTION '% SELECT on public.% is %, expected %',
          role_name, r.view_name, NOT expected, expected;
      END IF;
      IF has_table_privilege(role_name, rel, 'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') THEN
        RAISE EXCEPTION '% holds a non-SELECT privilege on public.%', role_name, r.view_name;
      END IF;
    END LOOP;

    IF NOT has_table_privilege('service_role', rel, 'SELECT') THEN
      RAISE EXCEPTION 'service_role lost SELECT on public.%', r.view_name;
    END IF;
  END LOOP;
END
$$;
