-- Add self_service_open column to shifts
-- When true, members can sign themselves up for this shift
-- When false (default), only admins can assign members

ALTER TABLE shifts
ADD COLUMN self_service_open BOOLEAN DEFAULT false;

COMMENT ON COLUMN shifts.self_service_open IS 'When true, members can sign themselves up for this shift via the member portal';
