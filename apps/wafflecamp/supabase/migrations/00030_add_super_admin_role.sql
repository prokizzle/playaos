-- Add super_admin role to profiles table
-- This enables a higher privilege level above admin for system-wide configuration

-- Update profiles role constraint to include super_admin
ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE profiles ADD CONSTRAINT profiles_role_check
  CHECK (role IN ('applicant', 'member', 'admin', 'super_admin'));

-- Comment for documentation
COMMENT ON COLUMN profiles.role IS 'User role hierarchy: applicant < member < admin < super_admin';
