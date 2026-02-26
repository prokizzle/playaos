-- Migration: Summer Camp (Work Weekend) Module
-- Phase 3: Manages logistics for the pre-burn work weekend in May/June

-- Summer Camp event definition
CREATE TABLE IF NOT EXISTS summer_camp_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  year INTEGER NOT NULL DEFAULT EXTRACT(YEAR FROM NOW()),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  location TEXT,
  description TEXT,
  max_attendees INTEGER,
  airbnb_cost_per_person DECIMAL(10,2),
  food_cost_per_person DECIMAL(10,2),
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(year)
);

-- RSVPs for Summer Camp
CREATE TABLE IF NOT EXISTS summer_camp_rsvps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  event_id UUID NOT NULL REFERENCES summer_camp_events(id) ON DELETE CASCADE,

  -- Attendance
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'cancelled')),

  -- Lodging
  lodging_type TEXT NOT NULL DEFAULT 'camping' CHECK (lodging_type IN ('airbnb', 'camping', 'day_trip')),
  needs_bed BOOLEAN DEFAULT false,

  -- Dietary
  dietary_restrictions TEXT,

  -- Cost tracking
  owes_airbnb BOOLEAN DEFAULT false,
  owes_food BOOLEAN DEFAULT true,
  amount_paid DECIMAL(10,2) DEFAULT 0,

  -- Notes
  notes TEXT,

  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, event_id)
);

-- Work tasks for Summer Camp
CREATE TABLE IF NOT EXISTS summer_camp_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES summer_camp_events(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  category TEXT, -- e.g., 'welding', 'sorting', 'cleaning', 'building'
  max_signups INTEGER,
  required_skills TEXT[], -- e.g., ['welding', 'power_tools']
  estimated_hours DECIMAL(4,2),
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Task signups
CREATE TABLE IF NOT EXISTS summer_camp_task_signups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES summer_camp_tasks(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'signed_up' CHECK (status IN ('signed_up', 'completed', 'no_show')),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(task_id, user_id)
);

-- RLS Policies
ALTER TABLE summer_camp_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE summer_camp_rsvps ENABLE ROW LEVEL SECURITY;
ALTER TABLE summer_camp_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE summer_camp_task_signups ENABLE ROW LEVEL SECURITY;

-- Events: visible to all authenticated
DROP POLICY IF EXISTS "Summer camp events visible to authenticated" ON summer_camp_events;
CREATE POLICY "Summer camp events visible to authenticated"
  ON summer_camp_events
  FOR SELECT
  TO authenticated
  USING (is_active = true);

DROP POLICY IF EXISTS "Admins can manage summer camp events" ON summer_camp_events;
CREATE POLICY "Admins can manage summer camp events"
  ON summer_camp_events
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- RSVPs: users see own, admins see all
DROP POLICY IF EXISTS "Users can view own summer camp rsvp" ON summer_camp_rsvps;
CREATE POLICY "Users can view own summer camp rsvp"
  ON summer_camp_rsvps
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Users can manage own summer camp rsvp" ON summer_camp_rsvps;
CREATE POLICY "Users can manage own summer camp rsvp"
  ON summer_camp_rsvps
  FOR ALL
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Admins can manage all summer camp rsvps" ON summer_camp_rsvps;
CREATE POLICY "Admins can manage all summer camp rsvps"
  ON summer_camp_rsvps
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- Tasks: visible to all authenticated
DROP POLICY IF EXISTS "Summer camp tasks visible to authenticated" ON summer_camp_tasks;
CREATE POLICY "Summer camp tasks visible to authenticated"
  ON summer_camp_tasks
  FOR SELECT
  TO authenticated
  USING (is_active = true);

DROP POLICY IF EXISTS "Admins can manage summer camp tasks" ON summer_camp_tasks;
CREATE POLICY "Admins can manage summer camp tasks"
  ON summer_camp_tasks
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- Task signups: users see own, admins see all
DROP POLICY IF EXISTS "Users can view own task signups" ON summer_camp_task_signups;
CREATE POLICY "Users can view own task signups"
  ON summer_camp_task_signups
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Users can manage own task signups" ON summer_camp_task_signups;
CREATE POLICY "Users can manage own task signups"
  ON summer_camp_task_signups
  FOR ALL
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Admins can manage all task signups" ON summer_camp_task_signups;
CREATE POLICY "Admins can manage all task signups"
  ON summer_camp_task_signups
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- Indexes
CREATE INDEX IF NOT EXISTS idx_summer_camp_events_year ON summer_camp_events(year);
CREATE INDEX IF NOT EXISTS idx_summer_camp_rsvps_user ON summer_camp_rsvps(user_id);
CREATE INDEX IF NOT EXISTS idx_summer_camp_rsvps_event ON summer_camp_rsvps(event_id);
CREATE INDEX IF NOT EXISTS idx_summer_camp_tasks_event ON summer_camp_tasks(event_id);
CREATE INDEX IF NOT EXISTS idx_summer_camp_task_signups_task ON summer_camp_task_signups(task_id);
CREATE INDEX IF NOT EXISTS idx_summer_camp_task_signups_user ON summer_camp_task_signups(user_id);

-- Comments
COMMENT ON TABLE summer_camp_events IS 'Pre-burn work weekend events';
COMMENT ON TABLE summer_camp_rsvps IS 'RSVPs for summer camp with lodging and dietary info';
COMMENT ON TABLE summer_camp_tasks IS 'Work tasks available at summer camp';
COMMENT ON TABLE summer_camp_task_signups IS 'Member signups for specific tasks';
