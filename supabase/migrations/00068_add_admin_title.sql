-- Add admin_title field to profiles for camp leadership positions
-- This is a free-form text field displayed in the directory for admin users

ALTER TABLE profiles ADD COLUMN admin_title TEXT;

-- Add a comment explaining the field
COMMENT ON COLUMN profiles.admin_title IS 'Title/position for admin users (e.g., Camp Lead, Infrastructure, Music)';
