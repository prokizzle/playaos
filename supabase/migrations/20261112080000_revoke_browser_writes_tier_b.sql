SET lock_timeout = '2s';
SET statement_timeout = '60s';

-- playa-0i3qp.11.114 Tier B: browser roles lose the row writes on 38 operational tables
-- (applications and interviews, members and groups, commitments, shelters, bikes, shifts, tasks,
-- admin teams, meetings, inventory and kitchen, email broadcasts, push settings) that no policy
-- lets them perform.
--
-- Why
--   Supabase's default privileges (20260420072325_remote_schema.sql) granted ALL on every public
--   table to anon and authenticated. On these 38 tables no policy allows INSERT, UPDATE or DELETE,
--   so RLS already refuses them; the grant was the only thing left saying yes. No policy on any of
--   them names anon, so anon's SELECT never returned a row either. Tier A (20261112060000) did the
--   same for the 46 sensitive tables.
--   Prod, checked read-only on 2026-11-12: all 38 tables exist with RLS on; anon and authenticated
--   each hold INSERT, UPDATE and DELETE on all of them and anon holds SELECT on all of them; there
--   are 39 policies, all for SELECT, all to authenticated, none naming anon or public, and every
--   table has at least one; no column-only grant; no direct rls_client or PUBLIC grant.
--
-- Who reads and writes them
--   Every writer is the privileged client (dbAdmin). No dbRls (rls_client) query touches any of
--   them: the dbRls blocks in packages/db/src/queries/profiles.ts and payments.ts read only
--   profiles and payments, and those files read member_camp_years, shelters and shifts through
--   dbAdmin. No live app calls supabase-js .from() on them; apps/wafflecamp does, but its prod
--   Vercel project has no SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL.
--   apps/wafflecamp-mobile reads member_camp_years (lib/queries/profiles.ts) and shifts
--   (lib/queries/profiles.ts, lib/queries/shifts.ts); those reads keep working, because
--   authenticated keeps SELECT. It also upserts member_packing_items (lib/offline/
--   mutation-queue.ts). That write was already refused by RLS (no INSERT or UPDATE policy); after
--   this migration it is refused by the missing grant instead, with the same SQLSTATE 42501. The
--   project's edge logs for the 24 h before 2026-11-12 show no /rest/v1, RPC or realtime requests.
--   Realtime publishes interview_bookings only; authenticated keeps SELECT, so delivery is unchanged.
--
-- What changes, per row of the list below
--   REVOKE INSERT, UPDATE, DELETE FROM anon, authenticated, and REVOKE SELECT FROM anon.
--   authenticated keeps SELECT, which the listed policies filter. The migration fails if none of
--   the listed SELECT policies to authenticated exists. shifts lists both of its policies
--   (shifts_select_admin, shifts_select_org); either one keeps the read justified.
--   rls_client holds no direct grant and inherits anon's and authenticated's (20260513220700), so
--   it ends with exactly authenticated's privileges. service_role and postgres are unchanged.
--
-- Functions and views that read these tables
--   The 41 public views over Tier B tables are all security_invoker. Two of them are granted
--   SELECT to a browser role in prod: member_current_year (over member_camp_years) and
--   event_shift_coverage_summary (over shifts). authenticated keeps reading through them, because
--   table SELECT stays. anon read no rows through them before; it now gets a permission error.
--   This migration leaves view grants alone; those two belong to the per-view pass of .11.114.
--   Security-invoker functions run as their caller. get_event_task_tree (tasks) is called only
--   through dbAdmin (packages/db/src/queries/event-reports.ts). The trigger functions
--   inherit_shift_signup_event_id (shifts), inherit_meeting_date_option_event_id (meetings) and
--   inherit_meeting_rsvp_event_id (meetings, meeting_date_options) run as the role inserting the
--   child row, which is dbAdmin; a browser-role insert of that row is already refused by RLS.
--   SECURITY DEFINER functions over these tables run as their owner and are unaffected.
--
-- Locks: as measured for 20261112030000, GRANT and REVOKE rewrite each table's pg_class row and
-- take no lock on the table; only an uncommitted DDL on the same table makes them wait, bounded by
-- lock_timeout.
--
-- Rollback (hand-run, not a migration):
--   GRANT INSERT, UPDATE, DELETE ON <each table> TO anon, authenticated;
--   GRANT SELECT ON <each table> TO anon;

DO $$
DECLARE
  r record;
  rel regclass;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('application_messages', ARRAY['application_messages_select_org']),
      ('application_notes', ARRAY['application_notes_select_org']),
      ('application_scores', ARRAY['application_scores_select_org']),
      ('interview_bookings', ARRAY['interview_bookings_select_admin']),
      ('interviewer_availability', ARRAY['interviewer_availability_select_org']),
      ('interviewers', ARRAY['interviewers_select_org']),
      ('availability_overrides', ARRAY['availability_overrides_select_org']),
      ('booking_links', ARRAY['booking_links_select_org']),
      ('referrals', ARRAY['referrals_select_org']),
      ('member_camp_years', ARRAY['member_camp_years_select_org']),
      ('member_checklist_progress', ARRAY['member_checklist_progress_select_org']),
      ('member_custom_checklist_items', ARRAY['member_custom_checklist_items_select_org']),
      ('member_custom_packing_items', ARRAY['member_custom_packing_items_select_org']),
      ('member_packing_items', ARRAY['member_packing_items_select_org']),
      ('member_photo_export_jobs', ARRAY['member_photo_export_jobs_select_admin']),
      ('member_group_members', ARRAY['member_group_members_select_org']),
      ('member_groups', ARRAY['member_groups_select_org']),
      ('member_tag_assignments', ARRAY['member_tag_assignments_select_org']),
      ('member_tags', ARRAY['member_tags_select_org']),
      ('commitments', ARRAY['commitments_select_org']),
      ('member_commitments', ARRAY['member_commitments_select_org']),
      ('shelters', ARRAY['shelters_select_org']),
      ('bike_rentals', ARRAY['bike_rentals_select_org']),
      ('shifts', ARRAY['shifts_select_admin', 'shifts_select_org']),
      ('tasks', ARRAY['tasks_select_org']),
      ('task_comments', ARRAY['task_comments_select_org']),
      ('admin_team_members', ARRAY['admin_team_members_select_org']),
      ('admin_teams', ARRAY['admin_teams_select_org']),
      ('meetings', ARRAY['meetings_select_org']),
      ('meeting_date_options', ARRAY['meeting_date_options_select_org']),
      ('meeting_rsvps', ARRAY['meeting_rsvps_select_org']),
      ('inventory_items', ARRAY['inventory_items_select_org']),
      ('inventory_locations', ARRAY['inventory_locations_select_org']),
      ('inventory_transactions', ARRAY['inventory_transactions_select_org']),
      ('kitchen_daily_notes', ARRAY['kitchen_daily_notes_select_org']),
      ('email_broadcasts', ARRAY['email_broadcasts_select_org']),
      ('email_broadcast_recipients', ARRAY['email_broadcast_recipients_select_org']),
      ('push_settings', ARRAY['push_settings_select_org'])
    ) AS t(table_name, select_policies)
  LOOP
    rel := to_regclass(format('public.%I', r.table_name));
    IF rel IS NULL THEN
      RAISE EXCEPTION 'Tier B table public.% does not exist', r.table_name;
    END IF;

    -- What stays must still be justified, and nothing a browser role could use may exist.
    IF EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = r.table_name
        AND (p.cmd <> 'SELECT' OR p.roles && ARRAY['anon', 'public']::name[])
    ) THEN
      RAISE EXCEPTION 'public.% has a write or anon policy; it does not belong in Tier B', r.table_name;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = r.table_name
        AND p.policyname = ANY (r.select_policies)
        AND p.cmd = 'SELECT' AND p.roles @> ARRAY['authenticated']::name[]
    ) THEN
      RAISE EXCEPTION 'public.% keeps authenticated SELECT but none of % exists', r.table_name, r.select_policies;
    END IF;

    EXECUTE format('REVOKE INSERT, UPDATE, DELETE ON public.%I FROM anon, authenticated', r.table_name);
    EXECUTE format('REVOKE SELECT ON public.%I FROM anon', r.table_name);

    -- Post-condition for this row.
    IF has_table_privilege('anon', rel, 'SELECT, INSERT, UPDATE, DELETE')
       OR has_table_privilege('authenticated', rel, 'INSERT, UPDATE, DELETE')
       OR has_table_privilege('rls_client', rel, 'INSERT, UPDATE, DELETE') THEN
      RAISE EXCEPTION 'a browser role still holds a row privilege on public.%', r.table_name;
    END IF;
    IF NOT has_table_privilege('authenticated', rel, 'SELECT')
       OR NOT has_table_privilege('rls_client', rel, 'SELECT') THEN
      RAISE EXCEPTION 'authenticated/rls_client lost SELECT on public.%', r.table_name;
    END IF;
  END LOOP;
END
$$;
