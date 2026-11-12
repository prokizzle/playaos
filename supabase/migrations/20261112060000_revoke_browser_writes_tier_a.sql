SET lock_timeout = '2s';
SET statement_timeout = '60s';

-- playa-0i3qp.11.114 Tier A: browser roles lose the row writes on the 46 sensitive tables
-- (money, secrets, identity, audit trail) that no policy lets them perform.
--
-- Why
--   Supabase's default privileges (20260420072325_remote_schema.sql) granted ALL on every public
--   table to anon and authenticated. On these 46 tables no policy allows INSERT, UPDATE or DELETE,
--   so RLS already refuses them; the grant was the only thing left saying yes. No policy on any of
--   them names anon, so anon's SELECT never returned a row either. The batch 0 migration
--   (20261112030000) already removed TRUNCATE, REFERENCES and TRIGGER.
--   Prod, checked read-only on 2026-11-12: all 46 tables exist; anon and authenticated each hold
--   INSERT, UPDATE and DELETE on all of them and anon holds SELECT on all of them; no policy is for
--   a command other than SELECT or names anon or public; 44 have a SELECT policy to authenticated.
--
-- Who reads and writes them
--   Every reader and writer is the privileged client (dbAdmin). No dbRls (rls_client) query touches
--   any of them, and no live app calls supabase-js .from() on them. The only .from() calls are in
--   apps/wafflecamp, whose prod Vercel project has no SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL, and
--   two reads (documents, document_signatures) in apps/wafflecamp-mobile. The project's edge logs
--   for the 24 h before 2026-11-12 show 242 requests: 161 to /auth/v1 and none to /rest/v1, RPC or
--   realtime. That is a sample, not a guarantee, so authenticated keeps SELECT wherever a policy
--   grants it.
--
-- What changes, per row of the list below
--   keep_select = true (44 tables): REVOKE INSERT, UPDATE, DELETE FROM anon, authenticated, and
--     REVOKE SELECT FROM anon. authenticated keeps SELECT, which the named policy filters; the
--     migration fails if that policy is missing.
--   keep_select = false (2 tables): REVOKE ALL FROM anon, authenticated. Neither table has any
--     policy, so no browser role could read a row:
--     - platform_staff is read only by packages/db/src/queries/marketplace-moderation.ts through
--       dbAdmin (the platform-staff gate; schema/listings.ts documents it as server-only).
--     - phone_verifications is read and written only by packages/portal-data/src/
--       phone-verification.ts through dbAdmin.
--   rls_client holds no direct grant and inherits anon's and authenticated's
--   (20260513220700), so it ends with exactly authenticated's privileges. service_role and postgres
--   are unchanged. No column-level grant exists on any of these tables.
--
-- Functions and views that read these tables
--   Security-invoker functions run as their caller. get_amount_owed reads fee_tiers and
--   fee_assignments, and get_payment_status calls it (get_amount_paid reads payments and
--   dues_payments, outside Tier A). An authenticated caller keeps working, because SELECT stays and
--   the policies filter it as before. An anon caller got no rows before (no policy names anon); it
--   now gets a permission error instead of an empty result. No app calls them as anon.
--   The 23 public views over Tier A tables (budget, dues, payment, SAP, vendor and liability
--   summaries, inventory_shopping_list) are all security_invoker, and since 20261103120000 none is
--   granted to anon or authenticated. They are read through dbAdmin and are unaffected.
--
-- Locks: as measured for 20261112030000, GRANT and REVOKE rewrite each table's pg_class row and
-- take no lock on the table; only an uncommitted DDL on the same table makes them wait, bounded by
-- lock_timeout.
--
-- Rollback (hand-run, not a migration):
--   GRANT INSERT, UPDATE, DELETE ON <each table> TO anon, authenticated;
--   GRANT SELECT ON <each table> TO anon;
--   GRANT SELECT ON public.platform_staff, public.phone_verifications TO authenticated;

DO $$
DECLARE
  r record;
  rel regclass;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('add_ons', true, 'add_ons_select_org'),
      ('discount_code_events', true, 'discount_code_events_select_org'),
      ('discount_codes', true, 'discount_codes_select_admin'),
      ('discounts_applied', true, 'discounts_applied_select_org'),
      ('fee_assignments', true, 'fee_assignments_select_org'),
      ('fee_tiers', true, 'fee_tiers_select_org'),
      ('givebutter_tier_mappings', true, 'givebutter_tier_mappings_read_org'),
      ('givebutter_webhook_activities', true, 'givebutter_webhook_activities_read_org'),
      ('givebutter_webhook_activity_cursors', true, 'givebutter_webhook_activity_cursors_select_org'),
      ('givebutter_widgets', true, 'givebutter_widgets_select_org'),
      ('member_add_ons', true, 'member_add_ons_select_org'),
      ('pricing_windows', true, 'pricing_windows_select_org'),
      ('scholarships', true, 'scholarships_select_org'),
      ('transaction_reconciliation_skipped', true, 'transaction_reconciliation_skipped_select_org'),
      ('vendor_payments', true, 'vendor_payments_select_org'),
      ('vendor_quotes', true, 'vendor_quotes_select_org'),
      ('vendors', true, 'vendors_select_org'),
      ('budget_items', true, 'budget_items_select_org'),
      ('sap_allocations', true, 'sap_allocations_select_org'),
      ('sap_assignments', true, 'sap_assignments_select_org'),
      ('sap_day_allocations', true, 'sap_day_allocations_select_org'),
      ('admin_google_tokens', true, 'admin_google_tokens_select_org'),
      ('camp_keys', true, 'camp_keys_admin_read'),
      ('device_tokens', true, 'device_tokens_select_org'),
      ('phone_verifications', false, NULL),
      ('platform_staff', false, NULL),
      ('global_accounts', true, 'global_accounts_select_self'),
      ('org_abilities', true, 'org_abilities_select_org'),
      ('org_configs', true, 'org_configs_select_org'),
      ('migration_id_map', true, 'migration_id_map_select'),
      ('document_signatures', true, 'document_signatures_select_org'),
      ('documents', true, 'documents_select_org'),
      ('document_reminders', true, 'document_reminders_select_org'),
      ('application_audit_logs', true, 'application_audit_logs_select_admin'),
      ('inventory_audit_logs', true, 'inventory_audit_logs_select_org'),
      ('profile_edit_logs', true, 'profile_edit_logs_select_org'),
      ('checkin_log', true, 'checkin_log_select_admin'),
      ('email_logs', true, 'email_logs_select_admin'),
      ('push_logs', true, 'push_logs_select_org'),
      ('notification_log', true, 'notification_log_select_recipient'),
      ('webhook_logs', true, 'webhook_logs_select_org'),
      ('outbound_webhook_deliveries', true, 'outbound_webhook_deliveries_read_admin'),
      ('email_retries', true, 'email_retries_read_admin'),
      ('suppressed_addresses', true, 'suppressed_addresses_read_org'),
      ('reminder_sends', true, 'reminder_sends_select_admin'),
      ('kitchen_briefing_sends', true, 'kitchen_briefing_sends_select_admin')
    ) AS t(table_name, keep_select, select_policy)
  LOOP
    rel := to_regclass(format('public.%I', r.table_name));
    IF rel IS NULL THEN
      RAISE EXCEPTION 'Tier A table public.% does not exist', r.table_name;
    END IF;

    -- What stays must still be justified, and nothing a browser role could use may exist.
    IF EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = r.table_name
        AND (p.cmd <> 'SELECT' OR p.roles && ARRAY['anon', 'public']::name[])
    ) THEN
      RAISE EXCEPTION 'public.% has a write or anon policy; it does not belong in Tier A', r.table_name;
    END IF;
    IF r.keep_select AND NOT EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = r.table_name AND p.policyname = r.select_policy
        AND p.cmd = 'SELECT' AND p.roles @> ARRAY['authenticated']::name[]
    ) THEN
      RAISE EXCEPTION 'public.% keeps authenticated SELECT but policy % is missing', r.table_name, r.select_policy;
    END IF;
    IF NOT r.keep_select AND EXISTS (
      SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = r.table_name
    ) THEN
      RAISE EXCEPTION 'public.% loses every browser grant but has a policy', r.table_name;
    END IF;

    IF r.keep_select THEN
      EXECUTE format('REVOKE INSERT, UPDATE, DELETE ON public.%I FROM anon, authenticated', r.table_name);
      EXECUTE format('REVOKE SELECT ON public.%I FROM anon', r.table_name);
    ELSE
      EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', r.table_name);
    END IF;

    -- Post-condition for this row.
    IF has_table_privilege('anon', rel, 'SELECT, INSERT, UPDATE, DELETE')
       OR has_table_privilege('authenticated', rel, 'INSERT, UPDATE, DELETE')
       OR has_table_privilege('rls_client', rel, 'INSERT, UPDATE, DELETE') THEN
      RAISE EXCEPTION 'a browser role still holds a row privilege on public.%', r.table_name;
    END IF;
    IF has_table_privilege('authenticated', rel, 'SELECT') IS DISTINCT FROM r.keep_select
       OR has_table_privilege('rls_client', rel, 'SELECT') IS DISTINCT FROM r.keep_select THEN
      RAISE EXCEPTION 'authenticated/rls_client SELECT on public.% is not %', r.table_name, r.keep_select;
    END IF;
  END LOOP;
END
$$;
