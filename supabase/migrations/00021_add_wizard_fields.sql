-- Add wizard-specific columns to applications table
ALTER TABLE applications
ADD COLUMN IF NOT EXISTS draft_step INTEGER,
ADD COLUMN IF NOT EXISTS build_available BOOLEAN,
ADD COLUMN IF NOT EXISTS strike_available BOOLEAN,
ADD COLUMN IF NOT EXISTS build_skills TEXT,
ADD COLUMN IF NOT EXISTS build_arrival TEXT,
ADD COLUMN IF NOT EXISTS strike_departure TEXT,
ADD COLUMN IF NOT EXISTS strike_help TEXT;

-- Add draft status to allowed statuses
ALTER TABLE applications DROP CONSTRAINT IF EXISTS applications_status_check;
ALTER TABLE applications ADD CONSTRAINT applications_status_check
  CHECK (status IN (
    'draft', 'pending', 'invite_sent', 'interview_scheduled', 'interviewed',
    'approved', 'rejected', 'waitlisted'
  ));

-- Index for finding drafts by member
CREATE INDEX IF NOT EXISTS idx_applications_draft ON applications(member_id) WHERE status = 'draft';

-- Comments
COMMENT ON COLUMN applications.draft_step IS 'Current wizard step (1-5), null when submitted';
COMMENT ON COLUMN applications.build_available IS 'Can help with build week';
COMMENT ON COLUMN applications.strike_available IS 'Can help with strike/cleanup';
