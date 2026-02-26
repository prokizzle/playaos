-- Add 'scholarship' admin role for fine-grained scholarship access control.
-- Previously scholarships were gated behind the broad 'finance' role.
-- Super admins retain access via application-level getAdminRoles().

-- Grant the scholarship role to super_admin users who already have finance access
UPDATE profiles
SET admin_roles = array_append(admin_roles, 'scholarship')
WHERE role = 'super_admin'
  AND admin_roles IS NOT NULL
  AND NOT ('scholarship' = ANY(admin_roles));
