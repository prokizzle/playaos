-- Add directory_name_display preference to profiles
-- Controls how the member's name appears in the camp directory:
--   'name'       = First L. (default, real name with last initial)
--   'playa_name' = Playa name only
--   'both'       = First L. + playa name shown together
ALTER TABLE profiles
ADD COLUMN directory_name_display TEXT NOT NULL DEFAULT 'name'
CHECK (directory_name_display IN ('name', 'playa_name', 'both'));
