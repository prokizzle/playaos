SET lock_timeout = '2s';
SET statement_timeout = '60s';

-- playa-0i3qp.11.114 per-function pass: the 28 postgres-owned public functions that a browser role
-- can execute are pinned to an explicit EXECUTE target for anon and authenticated, and four of them
-- gain a fixed search_path.
--
-- Why
--   Supabase's default privileges (20260420072325_remote_schema.sql, ALTER DEFAULT PRIVILEGES FOR
--   ROLE postgres ... GRANT ALL ON FUNCTIONS TO anon / authenticated) grant EXECUTE on every new
--   public function to both browser roles directly. Several migrations revoked only PUBLIC, which
--   leaves those direct grants in place. 20261012180000 already revoked browser EXECUTE from every
--   other SECURITY DEFINER function. PostgREST exposes every executable function at /rest/v1/rpc.
--
-- Prod, checked read-only on 2026-11-12
--   247 public functions are executable by anon or authenticated; 219 belong to extensions
--   (owner supabase_admin) and are out of scope. The other 28 are owned by postgres and are the
--   rows below. Five lack a search_path: get_next_interviewer, the three inherit_* triggers and
--   is_camp_headcount_profile_role.
--   Their ACLs today:
--   - PUBLIC, anon, authenticated and service_role (14): current_clerk_user_id, current_org_id,
--     current_profile_id, current_supabase_user_id, get_amount_owed, get_amount_paid,
--     get_next_interviewer, get_payment_status, immutable_unaccent, the three inherit_* triggers,
--     is_camp_headcount_profile_role, page_blocks_set_updated_at.
--   - anon, authenticated and service_role, no PUBLIC (9): bm_has_embedding, bm_similar_items,
--     default_event_bounds, find_potential_member_duplicates, is_valid_event_timezone,
--     org_event_bounds, playaos_id_decode, playaos_id_encode, search_bm_hybrid.
--   - authenticated and service_role (5): the SECURITY DEFINER helpers.
--   service_role holds a direct grant on all 28 and keeps it.
--
-- Roles that lose EXECUTE only through PUBLIC
--   supabase_auth_admin holds no direct grant on any of the 28; it reached the 14 above only through
--   PUBLIC. It needs none of them: custom_access_token_hook references none of the 28, and its two
--   policies (profiles_select_auth_hook, oauth_clients_select_auth_hook) are USING (true). The
--   migration asserts it ends with EXECUTE on none.
--   These roles also reached the 14 only through PUBLIC and lose it: authenticator,
--   supabase_storage_admin, supabase_realtime_admin, supabase_functions_admin,
--   supabase_replication_admin, supabase_read_only_user, supabase_etl_admin, dashboard_user,
--   pgbouncer, supabase_privileged_role, cli_login_postgres. PostgREST, Storage and Realtime
--   evaluate policies after switching to the request role (anon or authenticated), so the browser
--   roles' grants are what those paths need; browser-function-privileges.integration.test.ts proves
--   an authenticated session still reads through a current_org_id() policy.
--
-- The rows, by target (anon_exec, auth_exec)
--   (true, true): current_org_id(). 143 policies TO authenticated call it, and
--     listing_images_select (TO public) and event_migration_mappings_deny_browser (TO anon,
--     authenticated) do too. anon keeps SELECT on listing_images (20261112100000), so anon
--     evaluates that policy and must keep EXECUTE.
--   (false, true):
--     - current_supabase_user_id(), current_profile_id(): called only by policies TO authenticated.
--     - immutable_unaccent(text): the index idx_profiles_name_trgm is on
--       lower(immutable_unaccent(name)), and an index expression is evaluated as the writing user.
--       authenticated and rls_client keep INSERT/UPDATE on profiles (the mobile profile and
--       push-token updates), so authenticated keeps EXECUTE. anon cannot write profiles.
--     - is_valid_event_timezone(text): the CHECK events_timezone_check calls it. No browser role
--       writes events today; authenticated keeps EXECUTE so a future policy-backed write needs no
--       grant change.
--   (false, false), read through dbAdmin only, called by nothing, or a trigger function:
--     find_potential_member_duplicates, get_amount_owed, get_amount_paid, get_payment_status,
--     default_event_bounds, org_event_bounds, search_bm_hybrid, bm_similar_items, bm_has_embedding,
--     playaos_id_encode, playaos_id_decode, is_camp_headcount_profile_role, current_clerk_user_id,
--     get_next_interviewer, page_blocks_set_updated_at, inherit_shift_signup_event_id,
--     inherit_meeting_date_option_event_id, inherit_meeting_rsvp_event_id.
--     A trigger function's EXECUTE is checked when the trigger is created, not when it fires, so
--     revoking it leaves inserts and updates through the trigger working
--     (browser-function-privileges.integration.test.ts proves it). No live supabase-js .rpc(), dbRls
--     query or pg_cron job calls any of them. current_clerk_user_id and get_next_interviewer are
--     dead and could be dropped; this migration only revokes.
--   SECURITY DEFINER, (false, true), assertion only: current_is_org_admin,
--     current_profile_ids_in_org, current_profile_can_read_event_requirements,
--     summer_camp_event_in_org, summer_camp_event_open_in_org. Policies TO authenticated call
--     them; 20261103120000 already revoked them from anon and PUBLIC.
--
-- Guards, from the catalog (run after the REVOKEs, so they see the final grants)
--   For each function and each browser session role (anon, authenticated, rls_client) that cannot
--   execute it any more, the migration fails if:
--   - pg_depend shows a policy that applies to that role (or public), a view that role can read,
--     an index, CHECK constraint, default or generated column on a table that role can insert into
--     or update, or a function that role can still execute;
--   - any other kind of object depends on it (a trigger is the one exception, see above);
--   - a policy that applies to that role names it in its USING or WITH CHECK text. Calls inside a
--     SQL function body that a policy inlines leave no pg_depend row, so the text is checked too;
--   - a SECURITY INVOKER function that role can still execute names it in its body.
--
-- search_path
--   get_next_interviewer and the three inherit_* triggers get search_path = public, pg_temp. Their
--   bodies reference only public tables.
--   is_camp_headcount_profile_role is the one named exception and keeps no search_path. It is a
--   LANGUAGE sql IMMUTABLE function the headcount views call, and a SET clause would stop Postgres
--   inlining it. Its body (role = ANY (ARRAY[...])) references no table or function, so there is
--   nothing for a search_path to resolve.
--
-- Post-conditions: exact EXECUTE for anon, authenticated and rls_client on all 28 (rls_client
-- inherits both roles, 20260513220700, and holds their union); no PUBLIC EXECUTE; service_role
-- executes all 28; supabase_auth_admin executes none; every row is owned by postgres and none
-- belongs to an extension.
--
-- Locks: REVOKE and ALTER FUNCTION rewrite the function's pg_proc row and take no lock on any
-- table; a concurrent DDL on the same function makes them wait, bounded by lock_timeout.
--
-- Rollback (hand-run, not a migration):
--   GRANT EXECUTE ON FUNCTION <each function below> TO anon, authenticated;
--   ALTER FUNCTION <the four> RESET search_path;

DO $$
DECLARE
  r record;
  fn regprocedure;
  overloads int;
  session_role text;
  can_execute boolean;
  expected boolean;
  dependent record;
  reachable boolean;
  offender text;
  pattern text;
  -- Per row: its oid and EXECUTE target.
  targets jsonb := '{}'::jsonb;
  target jsonb;
BEGIN
  -- Pass 1: guards on the rows themselves, the REVOKEs and the search_path changes.
  FOR r IN
    SELECT * FROM (VALUES
      ('current_org_id', false, true, true, false),
      ('current_supabase_user_id', false, false, true, false),
      ('current_profile_id', false, false, true, false),
      ('immutable_unaccent', false, false, true, false),
      ('is_valid_event_timezone', false, false, true, false),
      ('find_potential_member_duplicates', false, false, false, false),
      ('get_amount_owed', false, false, false, false),
      ('get_amount_paid', false, false, false, false),
      ('get_payment_status', false, false, false, false),
      ('default_event_bounds', false, false, false, false),
      ('org_event_bounds', false, false, false, false),
      ('search_bm_hybrid', false, false, false, false),
      ('bm_similar_items', false, false, false, false),
      ('bm_has_embedding', false, false, false, false),
      ('playaos_id_encode', false, false, false, false),
      ('playaos_id_decode', false, false, false, false),
      ('is_camp_headcount_profile_role', false, false, false, false),
      ('current_clerk_user_id', false, false, false, false),
      ('get_next_interviewer', false, false, false, true),
      ('page_blocks_set_updated_at', false, false, false, false),
      ('inherit_shift_signup_event_id', false, false, false, true),
      ('inherit_meeting_date_option_event_id', false, false, false, true),
      ('inherit_meeting_rsvp_event_id', false, false, false, true),
      ('current_is_org_admin', true, false, true, false),
      ('current_profile_ids_in_org', true, false, true, false),
      ('current_profile_can_read_event_requirements', true, false, true, false),
      ('summer_camp_event_in_org', true, false, true, false),
      ('summer_camp_event_open_in_org', true, false, true, false)
    ) AS t(fn_name, is_definer, anon_exec, auth_exec, fix_search_path)
  LOOP
    SELECT count(*), min(p.oid)::regprocedure INTO overloads, fn
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = r.fn_name;
    IF overloads <> 1 THEN
      RAISE EXCEPTION 'expected exactly one public.%, found %', r.fn_name, overloads;
    END IF;
    IF EXISTS (
      SELECT 1 FROM pg_depend d
      WHERE d.classid = 'pg_proc'::regclass AND d.objid = fn AND d.deptype = 'e'
    ) THEN
      RAISE EXCEPTION '% belongs to an extension', fn;
    END IF;
    IF (SELECT proowner FROM pg_proc WHERE oid = fn) <> 'postgres'::regrole THEN
      RAISE EXCEPTION '% is not owned by postgres', fn;
    END IF;
    IF (SELECT prosecdef FROM pg_proc WHERE oid = fn) IS DISTINCT FROM r.is_definer THEN
      RAISE EXCEPTION '% SECURITY DEFINER is %, expected %', fn, NOT r.is_definer, r.is_definer;
    END IF;

    targets := targets || jsonb_build_object(r.fn_name, jsonb_build_object(
      'fn', fn::oid,
      'anon', r.anon_exec,
      'authenticated', r.auth_exec,
      'fix_search_path', r.fix_search_path));

    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', fn);
    IF NOT r.anon_exec THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM anon', fn);
    END IF;
    IF NOT r.auth_exec THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM authenticated', fn);
    END IF;

    IF r.fix_search_path THEN
      IF EXISTS (
        SELECT 1 FROM pg_proc p, unnest(p.proconfig) AS c(setting)
        WHERE p.oid = fn AND c.setting LIKE 'search_path=%'
      ) THEN
        RAISE EXCEPTION '% already sets a search_path', fn;
      END IF;
      EXECUTE format('ALTER FUNCTION %s SET search_path = public, pg_temp', fn);
    END IF;
  END LOOP;

  -- Pass 2: dependency guards and post-conditions, against the final grants.
  FOR r IN
    SELECT p.oid::regprocedure AS fn, t.key AS fn_name, p.proconfig, p.proacl
    FROM jsonb_each(targets) AS t(key, value)
    JOIN pg_proc p ON p.oid = (t.value ->> 'fn')::oid
  LOOP
    pattern := '\m' || r.fn_name || '\s*\(';
    target := targets -> r.fn_name;

    FOREACH session_role IN ARRAY ARRAY['anon', 'authenticated', 'rls_client'] LOOP
      can_execute := has_function_privilege(session_role, r.fn, 'EXECUTE');
      expected := CASE session_role
        WHEN 'rls_client' THEN (target ->> 'anon')::boolean OR (target ->> 'authenticated')::boolean
        ELSE (target ->> session_role)::boolean
      END;
      IF can_execute IS DISTINCT FROM expected THEN
        RAISE EXCEPTION '% EXECUTE on % is %, expected %', session_role, r.fn, can_execute, expected;
      END IF;
      CONTINUE WHEN can_execute;

      FOR dependent IN
        SELECT d.classid::regclass AS catalog, d.objid
        FROM pg_depend d
        WHERE d.refclassid = 'pg_proc'::regclass AND d.refobjid = r.fn AND d.deptype = 'n'
      LOOP
        reachable := CASE dependent.catalog
          WHEN 'pg_trigger'::regclass THEN false
          WHEN 'pg_policy'::regclass THEN EXISTS (
            SELECT 1 FROM pg_policy pol, unnest(pol.polroles) AS pr(role_oid)
            WHERE pol.oid = dependent.objid
              AND (pr.role_oid = 0 OR pg_has_role(session_role, pr.role_oid, 'MEMBER')))
          WHEN 'pg_rewrite'::regclass THEN EXISTS (
            SELECT 1 FROM pg_rewrite rw
            WHERE rw.oid = dependent.objid AND has_table_privilege(session_role, rw.ev_class, 'SELECT'))
          WHEN 'pg_class'::regclass THEN EXISTS (
            SELECT 1 FROM pg_index i
            WHERE i.indexrelid = dependent.objid
              AND has_table_privilege(session_role, i.indrelid, 'INSERT, UPDATE'))
          WHEN 'pg_constraint'::regclass THEN EXISTS (
            SELECT 1 FROM pg_constraint con
            WHERE con.oid = dependent.objid
              AND (con.conrelid = 0 OR has_table_privilege(session_role, con.conrelid, 'INSERT, UPDATE')))
          WHEN 'pg_attrdef'::regclass THEN EXISTS (
            SELECT 1 FROM pg_attrdef ad
            WHERE ad.oid = dependent.objid AND has_table_privilege(session_role, ad.adrelid, 'INSERT, UPDATE'))
          WHEN 'pg_proc'::regclass THEN has_function_privilege(session_role, dependent.objid, 'EXECUTE')
          ELSE true
        END;
        IF dependent.catalog = 'pg_class'::regclass
           AND NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid = dependent.objid) THEN
          reachable := true;
        END IF;
        IF reachable THEN
          RAISE EXCEPTION '% can no longer execute %, but % object % depending on it is reachable by it',
            session_role, r.fn, dependent.catalog, dependent.objid;
        END IF;
      END LOOP;

      SELECT string_agg(format('%s on %s', pol.polname, pol.polrelid::regclass), ', ') INTO offender
      FROM pg_policy pol
      WHERE (pg_get_expr(pol.polqual, pol.polrelid) ~ pattern
          OR pg_get_expr(pol.polwithcheck, pol.polrelid) ~ pattern)
        AND EXISTS (
          SELECT 1 FROM unnest(pol.polroles) AS pr(role_oid)
          WHERE pr.role_oid = 0 OR pg_has_role(session_role, pr.role_oid, 'MEMBER'));
      IF offender IS NOT NULL THEN
        RAISE EXCEPTION '% can no longer execute %, but these policies name it: %', session_role, r.fn, offender;
      END IF;

      SELECT string_agg(p.oid::regprocedure::text, ', ') INTO offender
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.oid <> r.fn AND NOT p.prosecdef
        AND p.prosrc ~ pattern
        AND has_function_privilege(session_role, p.oid, 'EXECUTE');
      IF offender IS NOT NULL THEN
        RAISE EXCEPTION '% can no longer execute %, but invoker functions it can execute call it: %',
          session_role, r.fn, offender;
      END IF;
    END LOOP;

    IF r.proacl IS NULL OR EXISTS (
      SELECT 1 FROM aclexplode(r.proacl) AS a WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'
    ) THEN
      RAISE EXCEPTION 'PUBLIC can still execute %', r.fn;
    END IF;

    IF NOT has_function_privilege('service_role', r.fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'service_role lost EXECUTE on %', r.fn;
    END IF;
    IF has_function_privilege('supabase_auth_admin', r.fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'supabase_auth_admin can still execute %', r.fn;
    END IF;

    IF (target ->> 'fix_search_path')::boolean
       AND NOT coalesce(r.proconfig @> ARRAY['search_path=public, pg_temp'], false) THEN
      RAISE EXCEPTION '% does not set search_path = public, pg_temp', r.fn;
    END IF;
    IF r.fn_name = 'is_camp_headcount_profile_role' AND r.proconfig IS NOT NULL THEN
      RAISE EXCEPTION '% must stay inlinable and set no configuration', r.fn;
    END IF;
  END LOOP;

  IF (SELECT count(*) FROM jsonb_object_keys(targets)) <> 28 THEN
    RAISE EXCEPTION 'expected 28 functions, found %', (SELECT count(*) FROM jsonb_object_keys(targets));
  END IF;
END
$$;
