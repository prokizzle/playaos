-- Migration: Security hardening from Supabase linter audit
-- Fixes: function_search_path_mutable, rls_disabled_in_public (segment_templates)

-- ── 1. Enable RLS on segment_templates ──────────────────────────────────────
-- Table has no client-side queries but should be locked down as best practice.

ALTER TABLE public.segment_templates ENABLE ROW LEVEL SECURITY;

-- Admin-only access (matches existing admin patterns in the codebase)
DROP POLICY IF EXISTS segment_templates_admin ON public.segment_templates;
CREATE POLICY segment_templates_admin
  ON public.segment_templates FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
        AND profiles.role = 'admin'
    )
  );

-- ── 2. Pin search_path on all flagged functions ──────────────────────────────
-- Prevents search_path injection on SECURITY DEFINER and regular functions.
-- Use public before pg_temp so trusted schema objects are resolved before any
-- session temp objects (PostgreSQL SECURITY DEFINER guidance).

ALTER FUNCTION public.update_updated_at() SET search_path TO public, pg_temp;
ALTER FUNCTION public.set_referral_code() SET search_path TO public, pg_temp;
ALTER FUNCTION public.queue_push_notifications(uuid[], text, text, jsonb, uuid) SET search_path TO public, pg_temp;
ALTER FUNCTION public.generate_referral_code() SET search_path TO public, pg_temp;
ALTER FUNCTION public.set_profile_referral_code() SET search_path TO public, pg_temp;
ALTER FUNCTION public.calculate_sap_needs() SET search_path TO public, pg_temp;
ALTER FUNCTION public.current_user_has_role(text) SET search_path TO public, pg_temp;
ALTER FUNCTION public.queue_push_for_segment(uuid, text, text, jsonb, text, integer) SET search_path TO public, pg_temp;
ALTER FUNCTION public.update_overdue_payments() SET search_path TO public, pg_temp;
ALTER FUNCTION public.unread_notification_count(uuid) SET search_path TO public, pg_temp;
ALTER FUNCTION public.assign_rv_fee_tier() SET search_path TO public, pg_temp;
ALTER FUNCTION public.has_admin_role(uuid, text) SET search_path TO public, pg_temp;
ALTER FUNCTION public.log_inventory_change() SET search_path TO public, pg_temp;
ALTER FUNCTION public.set_task_completion() SET search_path TO public, pg_temp;
ALTER FUNCTION public.get_current_member_id() SET search_path TO public, pg_temp;
ALTER FUNCTION public.categorize_line_item(text) SET search_path TO public, pg_temp;
ALTER FUNCTION public.update_device_tokens_updated_at() SET search_path TO public, pg_temp;
ALTER FUNCTION public.get_user_payment_details(uuid, int) SET search_path TO public, pg_temp;
ALTER FUNCTION public.is_admin() SET search_path TO public, pg_temp;
ALTER FUNCTION public.get_segment_recipients(text, integer) SET search_path TO public, pg_temp;
ALTER FUNCTION public.log_application_status_change() SET search_path TO public, pg_temp;
ALTER FUNCTION public.handle_new_user() SET search_path TO public, pg_temp;
ALTER FUNCTION public.queue_push_for_user(uuid, text, text, jsonb) SET search_path TO public, pg_temp;
ALTER FUNCTION public.create_campaign_user_profile() SET search_path TO public, pg_temp;
ALTER FUNCTION public.mark_invitation_joined() SET search_path TO public, pg_temp;
ALTER FUNCTION public.prevent_task_cycles() SET search_path TO public, pg_temp;
ALTER FUNCTION public.get_amount_paid(uuid, int) SET search_path TO public, pg_temp;
ALTER FUNCTION public.update_scheduling_updated_at_column() SET search_path TO public, pg_temp;
ALTER FUNCTION public.calculate_trash_quota(uuid) SET search_path TO public, pg_temp;
ALTER FUNCTION public.get_next_interviewer() SET search_path TO public, pg_temp;
ALTER FUNCTION public.check_sap_allocation_limit() SET search_path TO public, pg_temp;
ALTER FUNCTION public.get_payment_status(uuid, int) SET search_path TO public, pg_temp;
ALTER FUNCTION public.sync_profile_name_from_parts() SET search_path TO public, pg_temp;
ALTER FUNCTION public.check_application_profile_sync() SET search_path TO public, pg_temp;
ALTER FUNCTION public.get_amount_owed(uuid, int) SET search_path TO public, pg_temp;
ALTER FUNCTION public.update_admin_google_tokens_updated_at() SET search_path TO public, pg_temp;
ALTER FUNCTION public.send_push_notification(uuid[], text, text, text, jsonb) SET search_path TO public, pg_temp;
ALTER FUNCTION public.update_scholarships_updated_at() SET search_path TO public, pg_temp;
ALTER FUNCTION public.increment_discount_code_usage(uuid) SET search_path TO public, pg_temp;
ALTER FUNCTION public.get_user_notifications(uuid) SET search_path TO public, pg_temp;
ALTER FUNCTION public.queue_push_by_role(text, text, text, jsonb, uuid) SET search_path TO public, pg_temp;
ALTER FUNCTION public.update_push_queue_updated_at() SET search_path TO public, pg_temp;
ALTER FUNCTION public.update_listings_updated_at() SET search_path TO public, pg_temp;
ALTER FUNCTION public.update_push_settings_updated_at() SET search_path TO public, pg_temp;

-- ── 3. Remove broad SELECT policies on public storage buckets ───────────────
-- Public buckets serve files by URL without needing a SELECT policy.
-- These policies only enable .list() which exposes all filenames to any client.

DROP POLICY IF EXISTS "Public photo access" ON storage.objects;
DROP POLICY IF EXISTS "Anyone can read listing images storage" ON storage.objects;
