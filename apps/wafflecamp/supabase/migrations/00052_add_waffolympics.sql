-- Migration: WaffOlympics Event Management
-- Phase 3: Digitizes scoring and teams for the camp's major interactive event

-- Teams for WaffOlympics
CREATE TABLE IF NOT EXISTS waffolympics_teams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  year INTEGER NOT NULL DEFAULT EXTRACT(YEAR FROM NOW()),
  name TEXT NOT NULL,
  color TEXT, -- Team color for display (hex or name)
  mascot TEXT, -- Fun team mascot
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(year, name)
);

-- Team member assignments
CREATE TABLE IF NOT EXISTS waffolympics_team_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id UUID NOT NULL REFERENCES waffolympics_teams(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role TEXT DEFAULT 'participant' CHECK (role IN ('captain', 'participant')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(team_id, user_id)
);

-- Event types/games
CREATE TABLE IF NOT EXISTS waffolympics_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  year INTEGER NOT NULL DEFAULT EXTRACT(YEAR FROM NOW()),
  name TEXT NOT NULL,
  description TEXT,
  scoring_type TEXT DEFAULT 'points' CHECK (scoring_type IN ('points', 'time', 'distance', 'ranked')),
  max_score INTEGER, -- For points-based events
  scheduled_time TIMESTAMPTZ,
  location TEXT,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Event scores
CREATE TABLE IF NOT EXISTS waffolympics_scores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES waffolympics_events(id) ON DELETE CASCADE,
  team_id UUID NOT NULL REFERENCES waffolympics_teams(id) ON DELETE CASCADE,
  score DECIMAL(10,2) NOT NULL,
  placement INTEGER, -- 1st, 2nd, 3rd place
  judge_id UUID REFERENCES profiles(id),
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(event_id, team_id)
);

-- Medal inventory tracking
CREATE TABLE IF NOT EXISTS waffolympics_medals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  year INTEGER NOT NULL DEFAULT EXTRACT(YEAR FROM NOW()),
  medal_type TEXT NOT NULL CHECK (medal_type IN ('gold', 'silver', 'bronze')),
  quantity_ordered INTEGER DEFAULT 0,
  quantity_available INTEGER DEFAULT 0,
  quantity_awarded INTEGER DEFAULT 0,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(year, medal_type)
);

-- Event roles (Referees, MC, etc.)
CREATE TABLE IF NOT EXISTS waffolympics_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID REFERENCES waffolympics_events(id) ON DELETE CASCADE,
  role_type TEXT NOT NULL CHECK (role_type IN ('referee', 'mc', 'scorekeeper', 'photographer')),
  user_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  -- Allow general roles (null event_id) or event-specific roles
  UNIQUE(event_id, role_type, user_id)
);

-- View for team standings/leaderboard
CREATE OR REPLACE VIEW waffolympics_standings AS
SELECT
  t.id as team_id,
  t.name as team_name,
  t.color,
  t.year,
  COUNT(DISTINCT s.event_id) as events_competed,
  SUM(CASE WHEN s.placement = 1 THEN 1 ELSE 0 END) as gold_medals,
  SUM(CASE WHEN s.placement = 2 THEN 1 ELSE 0 END) as silver_medals,
  SUM(CASE WHEN s.placement = 3 THEN 1 ELSE 0 END) as bronze_medals,
  SUM(
    CASE
      WHEN s.placement = 1 THEN 3
      WHEN s.placement = 2 THEN 2
      WHEN s.placement = 3 THEN 1
      ELSE 0
    END
  ) as total_points
FROM waffolympics_teams t
LEFT JOIN waffolympics_scores s ON t.id = s.team_id
WHERE t.is_active = true
GROUP BY t.id, t.name, t.color, t.year
ORDER BY total_points DESC;

-- RLS Policies
ALTER TABLE waffolympics_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE waffolympics_team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE waffolympics_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE waffolympics_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE waffolympics_medals ENABLE ROW LEVEL SECURITY;
ALTER TABLE waffolympics_roles ENABLE ROW LEVEL SECURITY;

-- Teams: visible to all authenticated, editable by admins
DROP POLICY IF EXISTS "WaffOlympics teams visible to authenticated" ON waffolympics_teams;
CREATE POLICY "WaffOlympics teams visible to authenticated"
  ON waffolympics_teams
  FOR SELECT
  TO authenticated
  USING (is_active = true);

DROP POLICY IF EXISTS "Admins can manage waffolympics teams" ON waffolympics_teams;
CREATE POLICY "Admins can manage waffolympics teams"
  ON waffolympics_teams
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- Team members: visible to all authenticated, editable by admins
DROP POLICY IF EXISTS "WaffOlympics team members visible to authenticated" ON waffolympics_team_members;
CREATE POLICY "WaffOlympics team members visible to authenticated"
  ON waffolympics_team_members
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Admins can manage waffolympics team members" ON waffolympics_team_members;
CREATE POLICY "Admins can manage waffolympics team members"
  ON waffolympics_team_members
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- Events: visible to all authenticated, editable by admins
DROP POLICY IF EXISTS "WaffOlympics events visible to authenticated" ON waffolympics_events;
CREATE POLICY "WaffOlympics events visible to authenticated"
  ON waffolympics_events
  FOR SELECT
  TO authenticated
  USING (is_active = true);

DROP POLICY IF EXISTS "Admins can manage waffolympics events" ON waffolympics_events;
CREATE POLICY "Admins can manage waffolympics events"
  ON waffolympics_events
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- Scores: visible to all authenticated, editable by admins and referees
DROP POLICY IF EXISTS "WaffOlympics scores visible to authenticated" ON waffolympics_scores;
CREATE POLICY "WaffOlympics scores visible to authenticated"
  ON waffolympics_scores
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Admins can manage waffolympics scores" ON waffolympics_scores;
CREATE POLICY "Admins can manage waffolympics scores"
  ON waffolympics_scores
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- Medals: admin only
DROP POLICY IF EXISTS "Admins can view waffolympics medals" ON waffolympics_medals;
CREATE POLICY "Admins can view waffolympics medals"
  ON waffolympics_medals
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

DROP POLICY IF EXISTS "Admins can manage waffolympics medals" ON waffolympics_medals;
CREATE POLICY "Admins can manage waffolympics medals"
  ON waffolympics_medals
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- Roles: visible to all authenticated, editable by admins
DROP POLICY IF EXISTS "WaffOlympics roles visible to authenticated" ON waffolympics_roles;
CREATE POLICY "WaffOlympics roles visible to authenticated"
  ON waffolympics_roles
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Admins can manage waffolympics roles" ON waffolympics_roles;
CREATE POLICY "Admins can manage waffolympics roles"
  ON waffolympics_roles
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
CREATE INDEX IF NOT EXISTS idx_waffolympics_teams_year ON waffolympics_teams(year);
CREATE INDEX IF NOT EXISTS idx_waffolympics_team_members_team ON waffolympics_team_members(team_id);
CREATE INDEX IF NOT EXISTS idx_waffolympics_team_members_user ON waffolympics_team_members(user_id);
CREATE INDEX IF NOT EXISTS idx_waffolympics_events_year ON waffolympics_events(year);
CREATE INDEX IF NOT EXISTS idx_waffolympics_scores_event ON waffolympics_scores(event_id);
CREATE INDEX IF NOT EXISTS idx_waffolympics_scores_team ON waffolympics_scores(team_id);
CREATE INDEX IF NOT EXISTS idx_waffolympics_medals_year ON waffolympics_medals(year);
CREATE INDEX IF NOT EXISTS idx_waffolympics_roles_event ON waffolympics_roles(event_id);

-- Comments
COMMENT ON TABLE waffolympics_teams IS 'Teams for WaffOlympics competition';
COMMENT ON TABLE waffolympics_team_members IS 'Team member assignments';
COMMENT ON TABLE waffolympics_events IS 'WaffOlympics events/games';
COMMENT ON TABLE waffolympics_scores IS 'Event scores by team';
COMMENT ON TABLE waffolympics_medals IS 'Medal inventory tracking';
COMMENT ON TABLE waffolympics_roles IS 'Event roles (referee, MC, etc.)';
COMMENT ON VIEW waffolympics_standings IS 'Team standings with medal counts and points';
