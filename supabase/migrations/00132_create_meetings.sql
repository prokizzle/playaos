-- Migration: Camp Meetings
-- Allows admins to create meetings with multiple date/time options
-- and members to RSVP with their preferred option.

-- ============================================================
-- Tables
-- ============================================================

CREATE TABLE meetings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  year INT NOT NULL DEFAULT EXTRACT(YEAR FROM NOW())::INT,
  title TEXT NOT NULL,
  description TEXT,
  is_mandatory BOOLEAN NOT NULL DEFAULT false,
  target_group TEXT NOT NULL DEFAULT 'all_members',
  created_by UUID REFERENCES profiles(id),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE meeting_date_options (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id UUID NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ,
  location TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE meeting_rsvps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id UUID NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  date_option_id UUID NOT NULL REFERENCES meeting_date_options(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(meeting_id, user_id)
);

-- ============================================================
-- Trigger: updated_at
-- ============================================================

CREATE TRIGGER set_meetings_updated_at
  BEFORE UPDATE ON meetings
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

-- ============================================================
-- Indexes
-- ============================================================

CREATE INDEX idx_meetings_year ON meetings(year);
CREATE INDEX idx_meeting_date_options_meeting ON meeting_date_options(meeting_id);
CREATE INDEX idx_meeting_rsvps_meeting ON meeting_rsvps(meeting_id);
CREATE INDEX idx_meeting_rsvps_user ON meeting_rsvps(user_id);

-- ============================================================
-- RLS
-- ============================================================

ALTER TABLE meetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE meeting_date_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE meeting_rsvps ENABLE ROW LEVEL SECURITY;

-- meetings: all authenticated can read, admins can write
CREATE POLICY "Authenticated users can view meetings"
  ON meetings FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Admins can insert meetings"
  ON meetings FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

CREATE POLICY "Admins can update meetings"
  ON meetings FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

CREATE POLICY "Admins can delete meetings"
  ON meetings FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- meeting_date_options: all authenticated can read, admins can write
CREATE POLICY "Authenticated users can view date options"
  ON meeting_date_options FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Admins can insert date options"
  ON meeting_date_options FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

CREATE POLICY "Admins can update date options"
  ON meeting_date_options FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

CREATE POLICY "Admins can delete date options"
  ON meeting_date_options FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- meeting_rsvps: all authenticated can read, users manage own, admins manage all
CREATE POLICY "Authenticated users can view RSVPs"
  ON meeting_rsvps FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Users can insert own RSVPs"
  ON meeting_rsvps FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users can update own RSVPs"
  ON meeting_rsvps FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "Users can delete own RSVPs"
  ON meeting_rsvps FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "Admins can manage all RSVPs"
  ON meeting_rsvps FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );
