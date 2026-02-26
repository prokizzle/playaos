-- Add bike rental preference fields to profiles

ALTER TABLE profiles
ADD COLUMN IF NOT EXISTS wants_bike_rental boolean DEFAULT false,
ADD COLUMN IF NOT EXISTS bike_type_preference text CHECK (bike_type_preference IN ('ebike', 'pedal'));

COMMENT ON COLUMN profiles.wants_bike_rental IS 'Whether member is interested in renting a bike';
COMMENT ON COLUMN profiles.bike_type_preference IS 'Preferred bike type: ebike or pedal';
