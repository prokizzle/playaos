-- Migration: Add camp year lifecycle management
-- Tracks year status (planning/active/finalized) and enables year rollover

CREATE TABLE camp_years (
  year INTEGER PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'planning'
    CHECK (status IN ('planning', 'active', 'finalized')),
  started_at TIMESTAMPTZ,
  finalized_at TIMESTAMPTZ,
  rolled_from_year INTEGER REFERENCES camp_years(year),
  lessons_learned TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- RLS
ALTER TABLE camp_years ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can manage camp years"
  ON camp_years
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

CREATE POLICY "Members can view camp years"
  ON camp_years
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('member', 'admin', 'super_admin')
    )
  );

-- Seed initial years
INSERT INTO camp_years (year, status, finalized_at)
VALUES (2025, 'finalized', NOW());

INSERT INTO camp_years (year, status, started_at, rolled_from_year)
VALUES (2026, 'planning', NOW(), 2025);
