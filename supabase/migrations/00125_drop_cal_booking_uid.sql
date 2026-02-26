-- Remove Cal.com integration: drop the cal_booking_uid column from applications.
-- This column was only written by the Cal.com webhook handler, which has been removed
-- in favor of the in-app booking system (booking_links + interview_bookings tables).

ALTER TABLE applications DROP COLUMN IF EXISTS cal_booking_uid;
