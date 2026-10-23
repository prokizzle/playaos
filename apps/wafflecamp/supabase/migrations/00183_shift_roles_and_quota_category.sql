-- Configurable shift roles and shift type quota categories.
-- Replaces hardcoded role CHECK and name-based quota matching.

-- 1. shift_roles: configurable roles for shift signups and member capabilities
CREATE TABLE shift_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  role_group TEXT NOT NULL DEFAULT 'general' CHECK (role_group IN ('waffle', 'camp', 'general')),
  is_lead_role BOOLEAN NOT NULL DEFAULT false,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

COMMENT ON TABLE shift_roles IS 'Configurable roles for shift signups. Used in shift_signups.role (slug) and profiles.shift_capabilities (slug).';

-- Seed current roles (match existing CHECK constraint)
INSERT INTO shift_roles (slug, label, role_group, is_lead_role, sort_order) VALUES
  ('volunteer', 'Volunteer', 'waffle', false, 0),
  ('lead', 'Lead', 'waffle', true, 1),
  ('grill_master', 'Grill Master', 'waffle', false, 2),
  ('batter_maker', 'Batter Maker', 'waffle', false, 3),
  ('fluffer', 'Fluffer', 'waffle', false, 4),
  ('water', 'Water', 'camp', false, 10),
  ('pump_trucks', 'Pump Trucks', 'camp', false, 11),
  ('placement', 'Placement', 'camp', false, 12),
  ('power_hookup', 'Power Hookup', 'camp', false, 13),
  ('burn_barrel', 'Burn Barrel', 'camp', false, 14),
  ('compost_recycling', 'Compost/Recycling', 'camp', false, 15);

-- Replace CHECK with FK so new roles can be added without migrations
ALTER TABLE shift_signups
  DROP CONSTRAINT IF EXISTS shift_signups_role_check;

ALTER TABLE shift_signups
  ADD CONSTRAINT shift_signups_role_fkey
  FOREIGN KEY (role) REFERENCES shift_roles(slug) ON DELETE RESTRICT;

-- RLS for shift_roles (everyone read; admin write)
ALTER TABLE shift_roles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "shift_roles_read" ON shift_roles
  FOR SELECT TO public USING (true);

CREATE POLICY "shift_roles_admin" ON shift_roles
  FOR ALL TO public USING (is_admin());

-- 2. shift_types.quota_category: which quota a shift type counts toward (replaces name matching)
ALTER TABLE shift_types
  ADD COLUMN IF NOT EXISTS quota_category TEXT
  CHECK (quota_category IS NULL OR quota_category IN ('waffle', 'dinner'));

COMMENT ON COLUMN shift_types.quota_category IS 'When set, signups for this shift type count toward the named quota (waffle or dinner). Null = does not count toward quota.';

-- Backfill from current names (best-effort; admins can adjust)
UPDATE shift_types SET quota_category = 'waffle'
WHERE LOWER(name) LIKE '%waffle%' AND quota_category IS NULL;

UPDATE shift_types SET quota_category = 'dinner'
WHERE quota_category IS NULL AND (
  LOWER(name) LIKE '%dinner%' OR LOWER(name) LIKE '%cook%' OR LOWER(name) LIKE '%serving%' OR LOWER(name) LIKE '%clean%' OR LOWER(name) LIKE '%kitchen%'
);
