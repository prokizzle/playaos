-- WAFW-342: payments and dues not showing after Givebutter payment
--
-- Root cause: member_dues_status view uses INNER JOIN member_camp_years (added in
-- 00221_scope_reports_to_current_year_attendees). Members who paid before creating
-- their camp year record don't appear in the view, so getMemberDuesStatus returned
-- the unpaid default even though payment records exist.
--
-- Fix (TypeScript): getMemberDuesStatus now falls back to querying payments and
-- dues_payments directly when the view returns no row for the user.
--
-- This migration grants the authenticated role SELECT on payments so the fallback
-- query works for members reading their own payment data via the member client.
-- (The existing RLS policy already restricts reads to user_id = auth.uid().)
--
-- No schema changes needed — the fix is in application code.
-- This migration is a no-op guard: it ensures the grant exists in case it was ever
-- dropped, matching the intent of the existing payments_read_own RLS policy.

GRANT SELECT ON payments TO authenticated;
GRANT SELECT ON dues_payments TO authenticated;
GRANT SELECT ON shelters TO authenticated;
