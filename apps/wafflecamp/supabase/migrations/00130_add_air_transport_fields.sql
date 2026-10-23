-- Add dedicated date/time fields for Burner Air and Private Plane transport modes.
-- Follows the same pattern as existing burner_bus_* columns (migration 00062, 00122).

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS burner_air_arrival_date date,
  ADD COLUMN IF NOT EXISTS burner_air_arrival_time time,
  ADD COLUMN IF NOT EXISTS burner_air_departure_date date,
  ADD COLUMN IF NOT EXISTS burner_air_departure_time time,
  ADD COLUMN IF NOT EXISTS private_plane_arrival_date date,
  ADD COLUMN IF NOT EXISTS private_plane_arrival_time time,
  ADD COLUMN IF NOT EXISTS private_plane_departure_date date,
  ADD COLUMN IF NOT EXISTS private_plane_departure_time time;
