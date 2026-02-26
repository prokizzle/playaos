-- Add burner bus arrival fields and container shipping info to profiles

-- Burner bus arrival details (only relevant when transport_mode = 'burner_bus')
ALTER TABLE profiles
ADD COLUMN IF NOT EXISTS burner_bus_arrival_date date,
ADD COLUMN IF NOT EXISTS burner_bus_arrival_time time;

-- Container shipping info
ALTER TABLE profiles
ADD COLUMN IF NOT EXISTS container_item_count integer DEFAULT 0,
ADD COLUMN IF NOT EXISTS container_shipping_notes text;

-- Add comments for documentation
COMMENT ON COLUMN profiles.burner_bus_arrival_date IS 'Date the burner bus arrives (when transport_mode = burner_bus)';
COMMENT ON COLUMN profiles.burner_bus_arrival_time IS 'Time the burner bus arrives (when transport_mode = burner_bus)';
COMMENT ON COLUMN profiles.container_item_count IS 'Number of items member is shipping in camp container';
COMMENT ON COLUMN profiles.container_shipping_notes IS 'Description of items being shipped in camp container';
