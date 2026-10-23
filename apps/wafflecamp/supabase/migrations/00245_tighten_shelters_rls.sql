-- Tighten shelters_read RLS policy.
--
-- The previous policy (USING (auth.uid() IS NOT NULL)) let any authenticated user
-- read all shelter rows. Members should only read their own shelter; admins can
-- still read via the authenticated role under the existing admin policy, while
-- service_role clients (for example via createServiceClient()) bypass RLS.
-- This change primarily prevents non-admin authenticated users from reading
-- other shelters.

DROP POLICY IF EXISTS "shelters_read" ON shelters;
CREATE POLICY "shelters_read" ON shelters FOR SELECT
  USING (owner_user_id = auth.uid());
