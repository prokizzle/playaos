-- app_config: singleton table for org-wide settings

CREATE TABLE app_config (
  id TEXT PRIMARY KEY DEFAULT 'default',
  camp_google_calendar_id TEXT,
  camp_google_calendar_name TEXT,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Enforce singleton: only the row with id = 'default' is allowed
ALTER TABLE app_config
  ADD CONSTRAINT app_config_singleton CHECK (id = 'default');

-- Seed the singleton row
INSERT INTO app_config (id) VALUES ('default');

-- RLS
ALTER TABLE app_config ENABLE ROW LEVEL SECURITY;

-- All authenticated users can read (calendar page needs this server-side)
CREATE POLICY "app_config_select" ON app_config
  FOR SELECT TO authenticated USING (true);

-- Only super_admins can update
CREATE POLICY "app_config_update" ON app_config
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
        AND profiles.role = 'super_admin'
    )
  );
