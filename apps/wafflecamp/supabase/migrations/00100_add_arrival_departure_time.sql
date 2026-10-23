-- Add time-of-day fields for arrival and departure on profiles
ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS arrival_time text,
  ADD COLUMN IF NOT EXISTS departure_time text;

COMMENT ON COLUMN profiles.arrival_time IS 'Time of day for playa arrival (e.g. "morning", "afternoon", "evening")';
COMMENT ON COLUMN profiles.departure_time IS 'Time of day for playa departure (e.g. "morning", "afternoon", "evening")';
