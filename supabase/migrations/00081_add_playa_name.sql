-- Add playa_name field for member profiles
-- This is the name/nickname used at Burning Man events

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS playa_name TEXT;

COMMENT ON COLUMN profiles.playa_name IS 'Playa name / camp nickname used at Burning Man';
