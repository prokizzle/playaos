-- PLA-1147: email_logs is classified admin-only, but its live SELECT policy was
-- `org_id = current_org_id()` — readable by ANY authenticated member of the org.
-- Email logs carry recipients, subjects and delivery status for the whole camp,
-- including admin correspondence. (Latent today: every reader uses dbAdmin, and
-- current_org_id() is NULL for bare browser sessions — ADR-061 — so the policy is
-- deny-all there. It becomes a real over-grant the moment anything reads it via
-- dbRls.)
--
-- Gate it on the canonical admin helper, matching the sibling email_retries table.

DROP POLICY IF EXISTS "email_logs_select_org" ON "public"."email_logs";

CREATE POLICY "email_logs_select_admin" ON "public"."email_logs"
  FOR SELECT
  TO "authenticated"
  USING ((org_id = current_org_id()) AND current_is_org_admin(org_id));
