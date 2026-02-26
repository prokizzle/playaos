-- Migration: Add Interview Scheduling System
-- Creates tables for interviewers, availability, and bookings

-- ============================================
-- INTERVIEWERS TABLE
-- Tracks which admins can conduct interviews and their Google Calendar connection
-- ============================================
CREATE TABLE IF NOT EXISTS interviewers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,

  -- Google OAuth credentials (encrypted in production)
  google_access_token TEXT,
  google_refresh_token TEXT,
  google_token_expires_at TIMESTAMPTZ,
  google_calendar_id TEXT DEFAULT 'primary',

  -- Status
  is_active BOOLEAN NOT NULL DEFAULT true,

  -- Timestamps
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Constraints
  CONSTRAINT interviewers_user_id_unique UNIQUE (user_id)
);

-- Index for active interviewers
CREATE INDEX IF NOT EXISTS idx_interviewers_active ON interviewers(is_active) WHERE is_active = true;

-- ============================================
-- INTERVIEWER AVAILABILITY PATTERNS
-- Weekly recurring availability (e.g., "Mondays 10am-12pm")
-- ============================================
CREATE TABLE IF NOT EXISTS interviewer_availability (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  interviewer_id UUID NOT NULL REFERENCES interviewers(id) ON DELETE CASCADE,

  -- Day of week (0 = Sunday, 6 = Saturday)
  day_of_week SMALLINT NOT NULL CHECK (day_of_week >= 0 AND day_of_week <= 6),

  -- Time range (stored in interviewer's timezone, but we normalize to UTC for queries)
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,

  -- Timezone for this availability pattern
  timezone TEXT NOT NULL DEFAULT 'America/Los_Angeles',

  -- Timestamps
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Constraints
  CONSTRAINT availability_time_order CHECK (start_time < end_time)
);

-- Index for finding availability by interviewer
CREATE INDEX IF NOT EXISTS idx_availability_interviewer ON interviewer_availability(interviewer_id);

-- ============================================
-- AVAILABILITY OVERRIDES
-- Date-specific exceptions (blocks or additional availability)
-- ============================================
CREATE TABLE IF NOT EXISTS availability_overrides (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  interviewer_id UUID NOT NULL REFERENCES interviewers(id) ON DELETE CASCADE,

  -- The specific date this override applies to
  override_date DATE NOT NULL,

  -- Override type: 'block' removes all availability, 'available' adds specific hours
  override_type TEXT NOT NULL CHECK (override_type IN ('block', 'available')),

  -- For 'available' type: specific time range
  start_time TIME,
  end_time TIME,

  -- Reason for the override (optional, for admin notes)
  reason TEXT,

  -- Timestamps
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Constraints
  CONSTRAINT override_time_order CHECK (
    override_type = 'block' OR (start_time IS NOT NULL AND end_time IS NOT NULL AND start_time < end_time)
  )
);

-- Index for finding overrides by date
CREATE INDEX IF NOT EXISTS idx_overrides_date ON availability_overrides(interviewer_id, override_date);

-- ============================================
-- BOOKING LINKS
-- Configuration for public booking pages
-- ============================================
CREATE TABLE IF NOT EXISTS booking_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  -- URL slug (e.g., "interview" -> /book/interview)
  slug TEXT NOT NULL UNIQUE,

  -- Display info
  title TEXT NOT NULL DEFAULT 'Interview',
  description TEXT,

  -- Booking configuration
  duration_minutes INTEGER NOT NULL DEFAULT 45,
  buffer_before_minutes INTEGER NOT NULL DEFAULT 0,
  buffer_after_minutes INTEGER NOT NULL DEFAULT 15,

  -- Scheduling limits
  min_notice_hours INTEGER NOT NULL DEFAULT 24,
  max_days_ahead INTEGER NOT NULL DEFAULT 30,

  -- Status
  is_active BOOLEAN NOT NULL DEFAULT true,

  -- Timestamps
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Insert default interview booking link
INSERT INTO booking_links (slug, title, description, duration_minutes, buffer_after_minutes)
VALUES ('interview', 'Applicant Interview', 'A 45-minute video call to get to know you and answer your questions about Waffles & House.', 45, 15)
ON CONFLICT (slug) DO NOTHING;

-- ============================================
-- INTERVIEW BOOKINGS
-- Scheduled interview appointments
-- ============================================
CREATE TABLE IF NOT EXISTS interview_bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  -- Link to booking configuration
  booking_link_id UUID NOT NULL REFERENCES booking_links(id) ON DELETE RESTRICT,

  -- Who is being interviewed (links to their application)
  application_id UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,

  -- Assigned interviewer
  interviewer_id UUID NOT NULL REFERENCES interviewers(id) ON DELETE RESTRICT,

  -- Candidate info (denormalized for easy access)
  candidate_name TEXT NOT NULL,
  candidate_email TEXT NOT NULL,

  -- Scheduled time (always stored in UTC)
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,

  -- Candidate's timezone at time of booking
  candidate_timezone TEXT NOT NULL,

  -- Google Calendar event ID (for updates/cancellations)
  google_event_id TEXT,

  -- Status
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'cancelled', 'completed', 'no_show')),
  cancelled_at TIMESTAMPTZ,
  cancelled_by TEXT, -- 'candidate' or 'admin' or user_id
  cancellation_reason TEXT,

  -- Timestamps
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Constraints
  CONSTRAINT booking_time_order CHECK (starts_at < ends_at)
);

-- Indexes for common queries
CREATE INDEX IF NOT EXISTS idx_bookings_interviewer_time ON interview_bookings(interviewer_id, starts_at) WHERE status = 'confirmed';
CREATE INDEX IF NOT EXISTS idx_bookings_application ON interview_bookings(application_id);
CREATE INDEX IF NOT EXISTS idx_bookings_status ON interview_bookings(status, starts_at);

-- ============================================
-- UPDATED_AT TRIGGERS
-- ============================================
CREATE OR REPLACE FUNCTION update_scheduling_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER update_interviewers_updated_at
  BEFORE UPDATE ON interviewers
  FOR EACH ROW EXECUTE FUNCTION update_scheduling_updated_at_column();

CREATE TRIGGER update_booking_links_updated_at
  BEFORE UPDATE ON booking_links
  FOR EACH ROW EXECUTE FUNCTION update_scheduling_updated_at_column();

CREATE TRIGGER update_interview_bookings_updated_at
  BEFORE UPDATE ON interview_bookings
  FOR EACH ROW EXECUTE FUNCTION update_scheduling_updated_at_column();

-- ============================================
-- RLS POLICIES
-- ============================================
ALTER TABLE interviewers ENABLE ROW LEVEL SECURITY;
ALTER TABLE interviewer_availability ENABLE ROW LEVEL SECURITY;
ALTER TABLE availability_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE booking_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE interview_bookings ENABLE ROW LEVEL SECURITY;

-- Interviewers: Admins can see all, users can see their own
CREATE POLICY "Admins can manage interviewers"
  ON interviewers FOR ALL
  TO authenticated
  USING (
    EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role IN ('admin', 'super_admin'))
  );

CREATE POLICY "Users can view their own interviewer record"
  ON interviewers FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- Availability: Admins can manage all, users can manage their own
CREATE POLICY "Admins can manage availability"
  ON interviewer_availability FOR ALL
  TO authenticated
  USING (
    EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role IN ('admin', 'super_admin'))
  );

CREATE POLICY "Interviewers can manage own availability"
  ON interviewer_availability FOR ALL
  TO authenticated
  USING (
    interviewer_id IN (SELECT id FROM interviewers WHERE user_id = auth.uid())
  );

-- Overrides: Same as availability
CREATE POLICY "Admins can manage overrides"
  ON availability_overrides FOR ALL
  TO authenticated
  USING (
    EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role IN ('admin', 'super_admin'))
  );

CREATE POLICY "Interviewers can manage own overrides"
  ON availability_overrides FOR ALL
  TO authenticated
  USING (
    interviewer_id IN (SELECT id FROM interviewers WHERE user_id = auth.uid())
  );

-- Booking links: Public read, admin write
CREATE POLICY "Anyone can view active booking links"
  ON booking_links FOR SELECT
  TO anon, authenticated
  USING (is_active = true);

CREATE POLICY "Admins can manage booking links"
  ON booking_links FOR ALL
  TO authenticated
  USING (
    EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role IN ('admin', 'super_admin'))
  );

-- Bookings: Public can create (for their own application), admins can manage all
CREATE POLICY "Admins can manage all bookings"
  ON interview_bookings FOR ALL
  TO authenticated
  USING (
    EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role IN ('admin', 'super_admin'))
  );

CREATE POLICY "Users can view their own bookings"
  ON interview_bookings FOR SELECT
  TO authenticated
  USING (
    application_id IN (SELECT id FROM applications WHERE user_id = auth.uid())
  );

-- ============================================
-- COMMENTS
-- ============================================
COMMENT ON TABLE interviewers IS 'Admins who can conduct interviews with Google Calendar integration';
COMMENT ON TABLE interviewer_availability IS 'Weekly recurring availability patterns for interviewers';
COMMENT ON TABLE availability_overrides IS 'Date-specific availability exceptions (blocks or additions)';
COMMENT ON TABLE booking_links IS 'Configuration for public booking pages';
COMMENT ON TABLE interview_bookings IS 'Scheduled interview appointments';
