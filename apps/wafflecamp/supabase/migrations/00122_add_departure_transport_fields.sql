-- Add departure transport mode and burner bus departure fields
-- Mirrors the existing arrival transport fields for return trip logistics

ALTER TABLE profiles
ADD COLUMN IF NOT EXISTS departure_transport_mode transport_mode,
ADD COLUMN IF NOT EXISTS burner_bus_departure_date date,
ADD COLUMN IF NOT EXISTS burner_bus_departure_time time;

COMMENT ON COLUMN profiles.departure_transport_mode IS 'How member is departing: may differ from arrival transport_mode';
COMMENT ON COLUMN profiles.burner_bus_departure_date IS 'Date of burner bus departure (when departure_transport_mode = burner_bus)';
COMMENT ON COLUMN profiles.burner_bus_departure_time IS 'Time of burner bus departure (when departure_transport_mode = burner_bus)';
