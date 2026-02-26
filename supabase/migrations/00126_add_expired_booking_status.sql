-- Migration: Add 'expired' to interview_bookings status
-- Enables the stale bookings cleanup cron to mark past-due bookings

-- Drop and recreate the CHECK constraint to include 'expired'
ALTER TABLE interview_bookings
  DROP CONSTRAINT IF EXISTS interview_bookings_status_check;

ALTER TABLE interview_bookings
  ADD CONSTRAINT interview_bookings_status_check
  CHECK (status IN ('confirmed', 'cancelled', 'completed', 'no_show', 'expired'));
