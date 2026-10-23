-- Add admin_title field to profiles
-- This allows admins to set a descriptive title/role for their profile
-- (e.g., "Camp Council", "Kitchen Lead", "Shift Coordinator")

ALTER TABLE profiles
ADD COLUMN IF NOT EXISTS admin_title TEXT;

COMMENT ON COLUMN profiles.admin_title IS 'Admin/leadership title displayed on profile (e.g., Camp Council, Kitchen Lead)';
