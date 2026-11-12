SET lock_timeout = '2s';
SET statement_timeout = '60s';

-- playa-0i3qp.11.114 Tier C: the last 63 public tables with no write policy are pinned to an
-- explicit browser-role target state. Tier A (20261112060000) and Tier B (20261112080000)
-- covered 84 tables; the 32 tables with a write policy are a separate pass.
--
-- Why a target state
--   Supabase's default privileges (20260420072325_remote_schema.sql) granted ALL on every public
--   table to anon and authenticated, but earlier migrations already narrowed many of these tables
--   one by one, so prod differs row by row. Each row below states the target
--   (anon_select, auth_select). The migration REVOKEs whatever exceeds it and never GRANTs. A
--   row already at target is an assertion only: the REVOKE is a no-op, and the guards and
--   post-condition pin the state so a later migration cannot silently widen it.
--
-- Column grants
--   Prod, checked read-only on 2026-11-12: exactly five public relations carry a column ACL, all
--   {anon=r/postgres, authenticated=r/postgres}: bm_art, bm_camps, bm_events, bm_occurrences and
--   listings (listings is in the write-policy pass). No view and no other table has one, so Tier A
--   (applied) and Tier B were checked against prod on that date and stand as written. The guard
--   below refuses any row without select_columns that carries a browser-role column grant.
--
-- Prod, checked read-only on 2026-11-12 (S/I/U/D for anon and authenticated)
--   All 63 exist with RLS on. No policy on any of them is for a command other than SELECT. There
--   is no direct rls_client or PUBLIC grant.
--   Already at target (41 rows, assertion only):
--   - The 24 tables with no policy and oauth_clients: both roles hold nothing.
--   - The four bm_* tables: no table-level privilege for either role; both read through
--     column-level SELECT grants (see below).
--   - 12 tables where only authenticated holds SELECT.
--   Changed (22 rows):
--   - packing_template_items, page_blocks: full S/I/U/D for both roles. Writes are revoked; both
--     roles keep SELECT, which the public policy filters.
--   - bike_rental_consents, push_queue, shelter_assignments, shift_signups: SELECT for both
--     roles. anon loses SELECT.
--   - 16 tables with full S/I/U/D for both roles: writes are revoked and anon loses SELECT.
--
-- The rows, by target
--   Rows with select_columns set: table-level SELECT stays absent and column SELECT stays exactly
--     as listed, for anon, authenticated and rls_client.
--   (false, false): the 24 no-policy tables (including the secret-holding exchange_codes,
--     refresh_tokens, interview_booking_tokens and profile_calendar_feed_tokens), oauth_clients
--     and bm_art, bm_camps, bm_events, bm_occurrences.
--     oauth_clients' only policy is oauth_clients_select_auth_hook for supabase_auth_admin, which
--     holds SELECT directly; this migration does not touch that grant, so custom_access_token_hook
--     (security invoker, run as supabase_auth_admin) keeps working.
--     The four bm_* tables (bm_camps, bm_art, bm_events, bm_occurrences) are read by anon and
--     authenticated through column-level SELECT grants, filtered by their public SELECT policy
--     (bm_*_select, USING true). 20260731000000_pla989_bm_reference_tables.sql withholds
--     contact_email and search_vector on bm_camps and bm_art, and contact and search_vector on
--     bm_events (upstream contact handles); 20260916153000_pla1183_bm_occurrences.sql grants
--     every column of bm_occurrences. A table-level REVOKE SELECT also revokes every column
--     privilege, so for rows with select_columns this migration never revokes SELECT; it
--     asserts that table-level SELECT is absent and that each role's column-SELECT set equals
--     select_columns exactly.
--   (true, true): packing_template_items (packing_template_items_select_all) and page_blocks
--     (page_blocks_read_global; page_blocks_read_org adds the org rows for authenticated).
--   (false, true): the 32 tables with a SELECT policy to authenticated.
--
-- Who reads and writes them
--   Every writer is the privileged client (dbAdmin). No dbRls (rls_client) query touches any of
--   them. The scan's hits are false positives: the dbRls blocks in packages/db/src/queries/
--   profiles.ts and payments.ts read only profiles and payments; packages/db/src/vault.ts and
--   apps/auth/src/lib/branding.ts read org_integrations and organizations through dbAdmin; and
--   packages/portal-data/src/summer-camp/rsvp.ts uses dbAdmin only.
--   No live app calls supabase-js .from() on them; apps/wafflecamp does, but its prod Vercel
--   project has no SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL. apps/wafflecamp-mobile reads
--   important_dates, shelter_assignments, shift_signups and shift_types (lib/queries/
--   dashboard.ts, profiles.ts, shifts.ts); authenticated keeps SELECT on all four. It writes
--   none of them.
--   Realtime publishes shift_signups from this list; authenticated keeps SELECT, so delivery is
--   unchanged.
--   No policy on any table references a table that loses every browser privilege here.
--
-- Functions and views that read these tables
--   Security-invoker functions run as their caller. bm_has_embedding, bm_similar_items and
--   search_bm_hybrid read bm_embeddings, where browser roles already hold nothing; none has a
--   code caller. org_event_bounds reads important_dates, where authenticated keeps SELECT.
--   SECURITY DEFINER functions over these tables run as their owner and are unaffected.
--   Every public view over these tables is security_invoker. Four views are granted SELECT to
--   authenticated (event_daily_headcount, event_participation_summary,
--   event_shift_coverage_summary, member_current_year), and the extension views
--   hypopg_list_indexes and hypopg_hidden_indexes to both roles. View grants are out of scope here
--   and belong to the per-view pass of .11.114.
--
-- Locks: as measured for 20261112030000, GRANT and REVOKE rewrite each table's pg_class row and
-- take no lock on the table; only an uncommitted DDL on the same table makes them wait, bounded by
-- lock_timeout.
--
-- Rollback (hand-run, not a migration; restores the 22 changed rows only):
--   GRANT INSERT, UPDATE, DELETE ON public.packing_template_items, public.page_blocks
--     TO anon, authenticated;
--   GRANT SELECT ON public.bike_rental_consents, public.push_queue, public.shelter_assignments,
--     public.shift_signups TO anon;
--   GRANT SELECT, INSERT, UPDATE, DELETE ON <each of the 16 tables> TO anon;
--   GRANT INSERT, UPDATE, DELETE ON <each of the 16 tables> TO authenticated;

DO $$
DECLARE
  r record;
  rel regclass;
  role_name text;
  readable text[];
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      -- No policy at all; already at target in prod (assertion only).
      ('account_deletions', false, false, NULL::text[], NULL::text[]),
      ('application_workflow_deliveries', false, false, NULL::text[], NULL::text[]),
      ('bm_embedding_runs', false, false, NULL::text[], NULL::text[]),
      ('bm_embeddings', false, false, NULL::text[], NULL::text[]),
      ('bm_sync_runs', false, false, NULL::text[], NULL::text[]),
      ('circuit_breaker_state', false, false, NULL::text[], NULL::text[]),
      ('demo_environment_markers', false, false, NULL::text[], NULL::text[]),
      ('demo_fixture_manifests', false, false, NULL::text[], NULL::text[]),
      ('exchange_codes', false, false, NULL::text[], NULL::text[]),
      ('interview_booking_tokens', false, false, NULL::text[], NULL::text[]),
      ('legacy_annual_write_audit', false, false, NULL::text[], NULL::text[]),
      ('migration_sessions', false, false, NULL::text[], NULL::text[]),
      ('notification_reads', false, false, NULL::text[], NULL::text[]),
      ('org_integrations', false, false, NULL::text[], NULL::text[]),
      ('organizations', false, false, NULL::text[], NULL::text[]),
      ('profile_calendar_feed_tokens', false, false, NULL::text[], NULL::text[]),
      ('public_application_submission_receipts', false, false, NULL::text[], NULL::text[]),
      ('rate_limits', false, false, NULL::text[], NULL::text[]),
      ('refresh_tokens', false, false, NULL::text[], NULL::text[]),
      ('refund_events', false, false, NULL::text[], NULL::text[]),
      ('scheduled_job_runs', false, false, NULL::text[], NULL::text[]),
      ('security_events', false, false, NULL::text[], NULL::text[]),
      ('shelter_payer_requests', false, false, NULL::text[], NULL::text[]),
      ('waiver_templates', false, false, NULL::text[], NULL::text[]),
      -- Only policy is for supabase_auth_admin; already at target in prod (assertion only).
      ('oauth_clients', false, false, NULL::text[], NULL::text[]),
      -- Public SELECT policy read through column grants; no table-level grant (assertion only).
      ('bm_art', false, false, ARRAY['bm_art_select'],
        ARRAY['uid', 'year', 'name', 'artist', 'description', 'hometown', 'category', 'program', 'url', 'donation_link', 'location', 'location_string', 'images', 'guided_tours', 'self_guided_tour_map', 'needs_volunteers', 'synced_at', 'created_at', 'updated_at']),
      ('bm_camps', false, false, ARRAY['bm_camps_select'],
        ARRAY['uid', 'year', 'name', 'description', 'hometown', 'landmark', 'url', 'accepting_campers', 'location', 'location_string', 'images', 'claimed_by_org_id', 'synced_at', 'created_at', 'updated_at']),
      ('bm_events', false, false, ARRAY['bm_events_select'],
        ARRAY['uid', 'year', 'event_id', 'title', 'slug', 'description', 'print_description', 'event_type', 'occurrence_set', 'all_day', 'check_location', 'other_location', 'url', 'hosted_by_camp_uid', 'located_at_art_uid', 'synced_at', 'created_at', 'updated_at']),
      ('bm_occurrences', false, false, ARRAY['bm_occurrences_select'],
        ARRAY['event_uid', 'year', 'start_time', 'end_time', 'date']),
      -- Public SELECT policy; full S/I/U/D in prod. Writes revoked, SELECT stays for both roles.
      ('packing_template_items', true, true, ARRAY['packing_template_items_select_all'], NULL::text[]),
      ('page_blocks', true, true, ARRAY['page_blocks_read_global'], NULL::text[]),
      -- Authenticated SELECT only in prod; already at target (assertion only).
      ('camp_participation_details', false, true, ARRAY['camp_participation_details_select_self_or_admin'], NULL::text[]),
      ('camp_services', false, true, ARRAY['camp_services_select_org'], NULL::text[]),
      ('event_dues_preferences', false, true, ARRAY['event_dues_preferences_select_self_or_admin'], NULL::text[]),
      ('event_participation_roles', false, true, ARRAY['event_participation_roles_select_self_or_admin'], NULL::text[]),
      ('event_participations', false, true, ARRAY['event_participations_select_self_or_admin'], NULL::text[]),
      ('event_phases', false, true, ARRAY['event_phases_select_admin'], NULL::text[]),
      ('event_requirement_completions', false, true, ARRAY['event_requirement_completions_select_self_or_admin'], NULL::text[]),
      ('event_requirements', false, true, ARRAY['event_requirements_select_participant_or_admin'], NULL::text[]),
      ('events', false, true, ARRAY['events_select_admin'], NULL::text[]),
      ('legacy_camp_year_details', false, true, ARRAY['legacy_camp_year_details_admin_select'], NULL::text[]),
      ('work_weekend_event_details', false, true, ARRAY['work_weekend_event_details_select_org_admin'], NULL::text[]),
      ('work_weekend_participation_details', false, true, ARRAY['work_weekend_participation_details_select_self_or_admin'], NULL::text[]),
      -- SELECT for anon and authenticated in prod. anon loses SELECT.
      ('bike_rental_consents', false, true, ARRAY['bike_rental_consents_select_own_or_admin'], NULL::text[]),
      ('push_queue', false, true, ARRAY['push_queue_select_org'], NULL::text[]),
      ('shelter_assignments', false, true, ARRAY['shelter_assignments_select_org'], NULL::text[]),
      ('shift_signups', false, true, ARRAY['shift_signups_select_admin_or_own'], NULL::text[]),
      -- Full S/I/U/D for both roles in prod. Writes revoked, anon loses SELECT.
      ('bike_inventory', false, true, ARRAY['bike_inventory_select_org'], NULL::text[]),
      ('bike_types', false, true, ARRAY['bike_types_select_org'], NULL::text[]),
      ('camp_settings', false, true, ARRAY['camp_settings_select_org'], NULL::text[]),
      ('camp_years', false, true, ARRAY['camp_years_select_org'], NULL::text[]),
      ('checklist_categories', false, true, ARRAY['checklist_categories_select_org'], NULL::text[]),
      ('checklist_items', false, true, ARRAY['checklist_items_select_org'], NULL::text[]),
      ('communities', false, true, ARRAY['communities_select'], NULL::text[]),
      ('email_templates', false, true, ARRAY['email_templates_select_org'], NULL::text[]),
      ('important_dates', false, true, ARRAY['important_dates_select_org'], NULL::text[]),
      ('menu_ingredients', false, true, ARRAY['menu_ingredients_select_org'], NULL::text[]),
      ('menu_items', false, true, ARRAY['menu_items_select_org'], NULL::text[]),
      ('org_content', false, true, ARRAY['org_content_select_org'], NULL::text[]),
      ('packing_list_categories', false, true, ARRAY['packing_list_categories_select_org'], NULL::text[]),
      ('packing_list_items', false, true, ARRAY['packing_list_items_select_org'], NULL::text[]),
      ('playa_resources', false, true, ARRAY['playa_resources_select_org'], NULL::text[]),
      ('shift_types', false, true, ARRAY['shift_types_select_org'], NULL::text[])
    ) AS t(table_name, anon_select, auth_select, select_policies, select_columns)
  LOOP
    rel := to_regclass(format('public.%I', r.table_name));
    IF rel IS NULL THEN
      RAISE EXCEPTION 'Tier C table public.% does not exist', r.table_name;
    END IF;

    -- A column ACL is invisible to has_table_privilege, and a table-level REVOKE SELECT would
    -- strip it. Only rows that declare select_columns may carry one for a browser role. The
    -- migration is one transaction, so raising here undoes every earlier row as well.
    IF r.select_columns IS NULL AND EXISTS (
      SELECT 1
      FROM pg_attribute a
      CROSS JOIN LATERAL aclexplode(a.attacl) AS acl
      JOIN pg_roles g ON g.oid = acl.grantee
      WHERE a.attrelid = rel AND a.attnum > 0 AND NOT a.attisdropped AND a.attacl IS NOT NULL
        AND g.rolname IN ('anon', 'authenticated', 'rls_client')
    ) THEN
      RAISE EXCEPTION 'public.% has a column grant to a browser role but declares no select_columns',
        r.table_name;
    END IF;

    -- No write policy, for any role.
    IF EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = r.table_name AND p.cmd <> 'SELECT'
    ) THEN
      RAISE EXCEPTION 'public.% has a write policy; it does not belong in Tier C', r.table_name;
    END IF;

    -- A browser SELECT that stays, table- or column-level, must be filtered by a named policy.
    IF (r.anon_select OR r.select_columns IS NOT NULL) AND NOT EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = r.table_name
        AND p.policyname = ANY (r.select_policies)
        AND p.cmd = 'SELECT' AND p.roles && ARRAY['anon', 'public']::name[]
    ) THEN
      RAISE EXCEPTION 'public.% keeps an anon read but none of % is a public SELECT policy',
        r.table_name, r.select_policies;
    END IF;
    IF r.auth_select AND NOT r.anon_select AND NOT EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = r.table_name
        AND p.policyname = ANY (r.select_policies)
        AND p.cmd = 'SELECT' AND p.roles @> ARRAY['authenticated']::name[]
    ) THEN
      RAISE EXCEPTION 'public.% keeps authenticated SELECT but none of % exists', r.table_name, r.select_policies;
    END IF;

    -- A role that reads nothing must not have a policy that suggests it reads the table.
    IF NOT r.anon_select AND r.select_columns IS NULL AND EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = r.table_name
        AND p.roles && ARRAY['anon', 'public']::name[]
    ) THEN
      RAISE EXCEPTION 'public.% has an anon or public policy but anon is not to read it', r.table_name;
    END IF;
    IF NOT r.auth_select AND r.select_columns IS NULL AND EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = r.table_name
        AND p.roles && ARRAY['authenticated']::name[]
    ) THEN
      RAISE EXCEPTION 'public.% has an authenticated policy but authenticated is not to read it', r.table_name;
    END IF;

    -- Reach the target by revoking only. A table-level REVOKE SELECT would also strip column
    -- grants, so it is never issued for a row with select_columns.
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE ON public.%I FROM anon, authenticated', r.table_name);
    IF r.select_columns IS NULL AND NOT r.anon_select THEN
      EXECUTE format('REVOKE SELECT ON public.%I FROM anon', r.table_name);
    END IF;
    IF r.select_columns IS NULL AND NOT r.auth_select THEN
      EXECUTE format('REVOKE SELECT ON public.%I FROM authenticated', r.table_name);
    END IF;

    -- Post-condition: the exact target for anon, authenticated and rls_client.
    IF has_table_privilege('anon', rel, 'INSERT, UPDATE, DELETE')
       OR has_table_privilege('authenticated', rel, 'INSERT, UPDATE, DELETE')
       OR has_table_privilege('rls_client', rel, 'INSERT, UPDATE, DELETE') THEN
      RAISE EXCEPTION 'a browser role still holds a row write on public.%', r.table_name;
    END IF;
    IF has_table_privilege('anon', rel, 'SELECT') IS DISTINCT FROM r.anon_select
       OR has_table_privilege('authenticated', rel, 'SELECT') IS DISTINCT FROM r.auth_select
       OR has_table_privilege('rls_client', rel, 'SELECT') IS DISTINCT FROM (r.anon_select OR r.auth_select) THEN
      RAISE EXCEPTION 'browser table SELECT on public.% is not anon=%, authenticated=%',
        r.table_name, r.anon_select, r.auth_select;
    END IF;
    IF r.select_columns IS NOT NULL THEN
      FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'rls_client'] LOOP
        SELECT coalesce(array_agg(a.attname::text ORDER BY a.attname::text COLLATE "C"), ARRAY[]::text[])
        INTO readable
        FROM pg_attribute a
        WHERE a.attrelid = rel AND a.attnum > 0 AND NOT a.attisdropped
          AND has_column_privilege(role_name, rel, a.attnum, 'SELECT');
        IF readable IS DISTINCT FROM (SELECT array_agg(c ORDER BY c COLLATE "C") FROM unnest(r.select_columns) AS c) THEN
          RAISE EXCEPTION 'column SELECT for % on public.% is %, expected %',
            role_name, r.table_name, readable, r.select_columns;
        END IF;
      END LOOP;
    END IF;
  END LOOP;
END
$$;
