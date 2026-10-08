-- discount_codes is admin-only.
--
-- discount_codes_select_org (`org_id = current_org_id()`) let any authenticated member of the
-- org SELECT every discount code, and the Waffles import synthesizes one live single-use code per
-- scholarship. A member who could read that table could redeem another member's scholarship.
-- Every reader (fee calculator, scholarship admin/sync, Givebutter campaigns, admin discount
-- settings, Waffles import) goes through dbAdmin, so no member-facing path needs a policy.
--
-- Gate SELECT on the canonical admin helper (same rule as requireAdminContext: admin/super_admin,
-- is_developer, or an admin_roles sub-role such as finance), matching email_logs_select_admin.
SET lock_timeout = '2s';
SET statement_timeout = '20s';

DROP POLICY IF EXISTS "discount_codes_select_org" ON "public"."discount_codes";
DROP POLICY IF EXISTS "discount_codes_select_admin" ON "public"."discount_codes";

CREATE POLICY "discount_codes_select_admin" ON "public"."discount_codes"
  FOR SELECT
  TO "authenticated"
  USING ((org_id = current_org_id()) AND current_is_org_admin(org_id));
