ALTER TABLE applications DROP CONSTRAINT IF EXISTS applications_status_check;
ALTER TABLE applications ADD CONSTRAINT applications_status_check
  CHECK (status = ANY (ARRAY['draft'::text, 'pending'::text, 'invite_sent'::text, 'interview_scheduled'::text, 'interviewed'::text, 'approved'::text, 'rejected'::text, 'waitlisted'::text, 'spam'::text]));
