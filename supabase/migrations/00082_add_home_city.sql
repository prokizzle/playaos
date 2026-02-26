-- Add home_city field for member profiles

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS home_city TEXT;

COMMENT ON COLUMN profiles.home_city IS 'Member home city for directory and profile display';
