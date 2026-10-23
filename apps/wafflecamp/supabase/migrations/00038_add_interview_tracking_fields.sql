-- Add interview tracking fields per NotebookLM requirements

-- Assigned interviewer (can be set before interview happens)
ALTER TABLE applications
ADD COLUMN IF NOT EXISTS assigned_interviewer_id UUID REFERENCES profiles(id);

-- Interview completed timestamp (separate from scheduled)
ALTER TABLE applications
ADD COLUMN IF NOT EXISTS interviewed_at TIMESTAMPTZ;

-- Interview red flags (structured array for concerns)
ALTER TABLE applications
ADD COLUMN IF NOT EXISTS interview_red_flags JSONB DEFAULT '[]';

-- Create index for assigned interviewer
CREATE INDEX IF NOT EXISTS idx_applications_assigned_interviewer
  ON applications(assigned_interviewer_id);

-- Add comments
COMMENT ON COLUMN applications.assigned_interviewer_id IS 'Admin assigned to interview this applicant';
COMMENT ON COLUMN applications.interviewed_at IS 'Timestamp when interview was completed';
COMMENT ON COLUMN applications.interview_red_flags IS 'Array of {flag: string, logged_by: uuid, logged_at: timestamp}';
