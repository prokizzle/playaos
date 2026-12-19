-- SUPA-01 / SUPA-02: close PostgREST paths reachable with an org-claim token.
--
-- Any member can obtain a JWT carrying `org_id` via the per-org public PKCE OAuth
-- client (custom_access_token_hook sets it for any profile in the client's org).
--
-- SUPA-01: payments, dues_payments, dues_collections and applications still granted
-- INSERT/UPDATE/DELETE/TRUNCATE to anon/authenticated, and their write policies
-- check only org membership (no role). A member could fabricate or alter payment and
-- dues rows. Every production write goes through dbAdmin (service_role), which keeps
-- its grants (rolbypassrls skips policies, not privileges). Same fix shape as
-- PLA-1056 (20260812010000): browser roles keep SELECT only.
--
-- SUPA-02: profiles_select was `org_id = current_org_id()`, exposing every profile
-- column (email, phone, birthday, emergency contacts, medical/dietary) of every member
-- to any org-claim token. Narrow to the caller's own profile or an org admin.
-- current_is_org_admin() is SECURITY DEFINER, so it does not recurse into this policy.
-- Member-to-member visibility belongs in a directory view, not in raw profiles reads.

SET lock_timeout = '2s';
SET statement_timeout = '60s';

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.payments FROM authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.payments FROM anon;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.dues_payments FROM authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.dues_payments FROM anon;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.dues_collections FROM authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.dues_collections FROM anon;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.applications FROM authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.applications FROM anon;

DROP POLICY IF EXISTS "profiles_select" ON "public"."profiles";

CREATE POLICY "profiles_select" ON "public"."profiles"
  FOR SELECT
  TO "authenticated"
  USING (
    (org_id = current_org_id())
    AND ((supabase_user_id = current_supabase_user_id()) OR current_is_org_admin(org_id))
  );

-- SUPA-01 (read half): payments_select was membership-only, so any org-claim token could
-- read every payment in the org, including raw_webhook_data (payer PII). Mirror the
-- dues_payments_select_admin_or_own shape: org admins, or the payer's own rows.
DROP POLICY IF EXISTS "payments_select" ON "public"."payments";

CREATE POLICY "payments_select" ON "public"."payments"
  FOR SELECT
  TO "authenticated"
  USING (
    current_is_org_admin(org_id)
    OR (user_id = ANY (current_profile_ids_in_org(org_id)))
  );
