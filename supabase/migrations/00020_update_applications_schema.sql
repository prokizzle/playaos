-- Add new columns to applications table for updated form
ALTER TABLE applications
ADD COLUMN IF NOT EXISTS how_heard TEXT,
ADD COLUMN IF NOT EXISTS burning_man_before BOOLEAN,
ADD COLUMN IF NOT EXISTS shelter_type TEXT,
ADD COLUMN IF NOT EXISTS shelter_mates TEXT,
ADD COLUMN IF NOT EXISTS ticket_status TEXT,
ADD COLUMN IF NOT EXISTS build_availability TEXT,
ADD COLUMN IF NOT EXISTS post_burn_availability TEXT,
ADD COLUMN IF NOT EXISTS agrees_to_principles BOOLEAN DEFAULT FALSE,
ADD COLUMN IF NOT EXISTS cal_booking_uid TEXT;

-- Add comments for documentation
COMMENT ON COLUMN applications.shelter_type IS 'Shelter type: joining_rv, bringing_rv, shiftpod_tent, car_truck';
COMMENT ON COLUMN applications.ticket_status IS 'Ticket status: looking, have_ticket';
