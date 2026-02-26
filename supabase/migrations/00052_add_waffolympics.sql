-- Migration: Camp Games Event Management
-- Phase 3: Digitizes scoring and teams for the camp's major interactive event

-- Teams for camp games
CREATE TABLE IF NOT EXISTS camp_games_teams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  year INTEGER NOT NULL DEFAULT EXTRACT(YEAR FROM NOW()),
  name TEXT NOT NULL,
  color TEXT, -- Team color for display (hex or name)
  mascot TEXT, -- Fun team mascot/emoji
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(year, name)
);

-- Team member assignments
CREATE TABLE IF NOT EXISTS camp_games_team_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id UUID NOT NULL REFERENCES camp_games_teams(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role TEXT DEFAULT 'participant' CHECK (role IN ('captain', 'participant')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(team_id, user_id)
);

-- Event types/games
CREATE TABLE IF NOT EXISTS camp_games_events (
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
CREATE TABLE IF NOT EXISTS camp_games_scores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES camp_games_events(id) ON DELETE CASCADE,
  team_id UUID NOT NULL REFERENCES camp_games_teams(id) ON DELETE CASCADE,
  score DECIMAL(10,2) NOT NULL,
  placement INTEGER, -- 1st, 2nd, 3rd place
  judge_id UUID REFERENCES profiles(id),
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(event_id, team_id)
);

-- Medal inventory tracking
CREATE TABLE IF NOT EXISTS camp_games_medals (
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
CREATE TABLE IF NOT EXISTS camp_games_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID REFERENCES camp_games_events(id) ON DELETE CASCADE,
  role_type TEXT NOT NULL CHECK (role_type IN ('referee', 'mc', 'scorekeeper', 'photographer')),
  user_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  -- Allow general roles (null event_id) or event-specific roles
  UNIQUE(event_id, role_type, user_id)
);

-- View for team standings/leaderboard
CREATE OR REPLACE VIEW camp_games_standings AS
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
FROM camp_games_teams t
LEFT JOIN camp_games_scores s ON t.id = s.team_id
WHERE t.is_active = true
GROUP BY t.id, t.name, t.color, t.year
ORDER BY total_points DESC;

-- RLS Policies
ALTER TABLE camp_games_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE camp_games_team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE camp_games_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE camp_games_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE camp_games_medals ENABLE ROW LEVEL SECURITY;
ALTER TABLE camp_games_roles ENABLE ROW LEVEL SECURITY;

-- Teams: visible to all authenticated, editable by admins
DROP POLICY IF EXISTS "Camp games teams visible to authenticated" ON camp_games_teams;
CREATE POLICY "Camp games teams visible to authenticated"
  ON camp_games_teams
  FOR SELECT
  TO authenticated
  USING (is_active = true);

DROP POLICY IF EXISTS "Admins can manage camp_games teams" ON camp_games_teams;
CREATE POLICY "Admins can manage camp_games teams"
  ON camp_games_teams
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
DROP POLICY IF EXISTS "Camp games team members visible to authenticated" ON camp_games_team_members;
CREATE POLICY "Camp games team members visible to authenticated"
  ON camp_games_team_members
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Admins can manage camp_games team members" ON camp_games_team_members;
CREATE POLICY "Admins can manage camp_games team members"
  ON camp_games_team_members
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
DROP POLICY IF EXISTS "Camp games events visible to authenticated" ON camp_games_events;
CREATE POLICY "Camp games events visible to authenticated"
  ON camp_games_events
  FOR SELECT
  TO authenticated
  USING (is_active = true);

DROP POLICY IF EXISTS "Admins can manage camp_games events" ON camp_games_events;
CREATE POLICY "Admins can manage camp_games events"
  ON camp_games_events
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
DROP POLICY IF EXISTS "Camp games scores visible to authenticated" ON camp_games_scores;
CREATE POLICY "Camp games scores visible to authenticated"
  ON camp_games_scores
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Admins can manage camp_games scores" ON camp_games_scores;
CREATE POLICY "Admins can manage camp_games scores"
  ON camp_games_scores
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
DROP POLICY IF EXISTS "Admins can view camp_games medals" ON camp_games_medals;
CREATE POLICY "Admins can view camp_games medals"
  ON camp_games_medals
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

DROP POLICY IF EXISTS "Admins can manage camp_games medals" ON camp_games_medals;
CREATE POLICY "Admins can manage camp_games medals"
  ON camp_games_medals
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
DROP POLICY IF EXISTS "Camp games roles visible to authenticated" ON camp_games_roles;
CREATE POLICY "Camp games roles visible to authenticated"
  ON camp_games_roles
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Admins can manage camp_games roles" ON camp_games_roles;
CREATE POLICY "Admins can manage camp_games roles"
  ON camp_games_roles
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
CREATE INDEX IF NOT EXISTS idx_camp_games_teams_year ON camp_games_teams(year);
CREATE INDEX IF NOT EXISTS idx_camp_games_team_members_team ON camp_games_team_members(team_id);
CREATE INDEX IF NOT EXISTS idx_camp_games_team_members_user ON camp_games_team_members(user_id);
CREATE INDEX IF NOT EXISTS idx_camp_games_events_year ON camp_games_events(year);
CREATE INDEX IF NOT EXISTS idx_camp_games_scores_event ON camp_games_scores(event_id);
CREATE INDEX IF NOT EXISTS idx_camp_games_scores_team ON camp_games_scores(team_id);
CREATE INDEX IF NOT EXISTS idx_camp_games_medals_year ON camp_games_medals(year);
CREATE INDEX IF NOT EXISTS idx_camp_games_roles_event ON camp_games_roles(event_id);

-- Comments
COMMENT ON TABLE camp_games_teams IS 'Teams for camp games competition';
COMMENT ON TABLE camp_games_team_members IS 'Team member assignments';
COMMENT ON TABLE camp_games_events IS 'Camp games events';
COMMENT ON TABLE camp_games_scores IS 'Event scores by team';
COMMENT ON TABLE camp_games_medals IS 'Medal inventory tracking';
COMMENT ON TABLE camp_games_roles IS 'Event roles (referee, MC, etc.)';
COMMENT ON VIEW camp_games_standings IS 'Team standings with medal counts and points';
