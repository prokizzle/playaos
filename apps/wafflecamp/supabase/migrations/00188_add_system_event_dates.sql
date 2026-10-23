-- Add slug and is_system columns to important_dates
-- slug: well-known identifier for system dates (e.g. 'burn_week')
-- is_system: prevents deletion of system-managed dates

ALTER TABLE important_dates
  ADD COLUMN IF NOT EXISTS slug TEXT,
  ADD COLUMN IF NOT EXISTS is_system BOOLEAN DEFAULT false;

-- Only one row per (year, slug) for named dates
CREATE UNIQUE INDEX IF NOT EXISTS idx_important_dates_year_slug
  ON important_dates (year, slug) WHERE slug IS NOT NULL;

-- Seed burn week for 2026 (Aug 30 – Sep 7)
INSERT INTO important_dates (title, description, date, end_date, category, is_visible, year, slug, is_system)
VALUES (
  'Burn Week',
  'Burning Man 2026 event dates',
  '2026-08-30',
  '2026-09-07',
  'event',
  true,
  2026,
  'burn_week',
  true
)
ON CONFLICT (year, slug) WHERE slug IS NOT NULL DO NOTHING;

-- Backfill burn week for 2025 (Aug 24 – Sep 1)
INSERT INTO important_dates (title, description, date, end_date, category, is_visible, year, slug, is_system)
VALUES (
  'Burn Week',
  'Burning Man 2025 event dates',
  '2025-08-24',
  '2025-09-01',
  'event',
  true,
  2025,
  'burn_week',
  true
)
ON CONFLICT (year, slug) WHERE slug IS NOT NULL DO NOTHING;
