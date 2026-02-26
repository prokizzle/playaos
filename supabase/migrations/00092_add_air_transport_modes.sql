-- Add air transport modes for members flying to playa
ALTER TYPE transport_mode ADD VALUE 'burner_air';
ALTER TYPE transport_mode ADD VALUE 'private_plane';

COMMENT ON TYPE transport_mode IS 'How member arrives: personal_vehicle, rv, burner_bus, rideshare, other, burner_air, private_plane';
