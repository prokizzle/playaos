-- Add "waitlisted" and "interviewed" to profiles status CHECK constraint.
-- These values are already being set by application actions but were missing
-- from the original constraint in migration 00022.

ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_status_check;
ALTER TABLE profiles ADD CONSTRAINT profiles_status_check
  CHECK (status IN (
    'registered', 'pending', 'invite_sent', 'interview_scheduled',
    'interviewed', 'approved', 'waitlisted', 'active', 'rejected', 'inactive'
  ));
