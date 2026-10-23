-- Migration: Add on-playa check-in/check-out presence tracking
-- Tracks who is currently in camp for safety, headcount, and coordination

CREATE TABLE checkin_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id),
  checked_in_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  checked_out_at TIMESTAMPTZ,
  type TEXT CHECK (type IN ('placement', 'donation', 'lnt', 'general')),
  notes TEXT
);

-- RLS
ALTER TABLE checkin_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can manage checkin log"
  ON checkin_log
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

CREATE POLICY "Members can view their own checkins"
  ON checkin_log
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- Indexes
CREATE INDEX idx_checkin_log_user_id ON checkin_log(user_id);
CREATE INDEX idx_checkin_log_checked_in_at ON checkin_log(checked_in_at);
CREATE INDEX idx_checkin_log_presence ON checkin_log(checked_in_at)
  WHERE checked_out_at IS NULL;
