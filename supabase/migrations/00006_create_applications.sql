-- Applications: application submissions and tracking
CREATE TABLE applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID REFERENCES members(id) ON DELETE CASCADE NOT NULL,
  year INT NOT NULL,

  -- Application responses
  why_join TEXT,
  burning_man_experience TEXT,
  referred_by_member_id UUID REFERENCES members(id),

  -- Status tracking
  status TEXT DEFAULT 'pending' CHECK (status IN (
    'pending', 'invite_sent', 'interview_scheduled', 'interviewed',
    'approved', 'rejected', 'waitlisted'
  )),
  submitted_at TIMESTAMPTZ DEFAULT NOW(),
  reviewed_by UUID REFERENCES members(id),
  reviewed_at TIMESTAMPTZ,

  -- Interview
  interview_scheduled_at TIMESTAMPTZ,
  interviewer_notes JSONB DEFAULT '[]',

  -- Decision
  decision TEXT CHECK (decision IN ('approved', 'rejected', 'waitlisted')),
  decision_made_by UUID REFERENCES members(id),
  decision_made_at TIMESTAMPTZ,
  rejection_reason TEXT,

  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),

  UNIQUE(member_id, year)
);

CREATE TRIGGER applications_updated_at
  BEFORE UPDATE ON applications
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

CREATE INDEX idx_applications_member ON applications(member_id);
CREATE INDEX idx_applications_year_status ON applications(year, status);
CREATE INDEX idx_applications_referred_by ON applications(referred_by_member_id);
