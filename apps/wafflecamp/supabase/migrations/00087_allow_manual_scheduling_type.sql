-- Allow 'manual' as a scheduling_type for interviewers
-- The existing CHECK constraint only permits 'google' and 'external'
ALTER TABLE interviewers DROP CONSTRAINT IF EXISTS interviewers_scheduling_type_check;
ALTER TABLE interviewers ADD CONSTRAINT interviewers_scheduling_type_check
  CHECK (scheduling_type IN ('google', 'external', 'manual'));
