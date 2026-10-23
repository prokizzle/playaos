-- Migration: Fix is_admin() function for RLS policies
-- The old function referenced the deprecated 'members' table and only checked for 'admin' role.
-- This update:
-- 1. Uses 'profiles' table instead of 'members'
-- 2. Includes 'super_admin' role
-- 3. Includes 'is_developer' flag for developer override access

-- Drop and recreate the is_admin function
CREATE OR REPLACE FUNCTION is_admin()
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()
    AND (
      role IN ('admin', 'super_admin')
      OR is_developer = TRUE
    )
  )
$$ LANGUAGE sql SECURITY DEFINER;

-- Also update get_current_member_id to use profiles (for backwards compatibility)
CREATE OR REPLACE FUNCTION get_current_member_id()
RETURNS UUID AS $$
  SELECT id FROM profiles WHERE id = auth.uid()
$$ LANGUAGE sql SECURITY DEFINER;

COMMENT ON FUNCTION is_admin() IS 'Check if current user has admin access (admin, super_admin, or is_developer)';
