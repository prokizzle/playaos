-- Givebutter Widget Configuration
--
-- Stores Givebutter widget IDs by category and tier/key so admins can
-- assign different payment widgets per dues tier, RV amperage, or donation.
--
-- Categories:
--   "dues"     → keyed by tier: base, standard, supporter, patron, or "default" fallback
--   "rv_addon" → keyed by amperage: 30, 50, or "all" fallback
--   "donation" → keyed by "default" (single widget)

CREATE TABLE givebutter_widgets (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category   TEXT NOT NULL,
  tier_key   TEXT NOT NULL DEFAULT 'default',
  widget_id  TEXT NOT NULL,
  label      TEXT,
  is_active  BOOLEAN NOT NULL DEFAULT true,
  year       INTEGER NOT NULL DEFAULT EXTRACT(YEAR FROM CURRENT_DATE),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Each (category, tier_key, year) combo must be unique
  CONSTRAINT givebutter_widgets_category_tier_year_unique
    UNIQUE (category, tier_key, year),

  -- category must be one of the known values
  CONSTRAINT givebutter_widgets_category_check
    CHECK (category IN ('dues', 'rv_addon', 'donation')),

  -- widget_id must be alphanumeric (matches client-side sanitization)
  CONSTRAINT givebutter_widgets_widget_id_check
    CHECK (widget_id ~ '^[a-zA-Z0-9]+$')
);

-- Index for the most common lookup: active widget by category + tier + year
CREATE INDEX idx_givebutter_widgets_lookup
  ON givebutter_widgets (category, tier_key, year)
  WHERE is_active = true;

-- Enable RLS
ALTER TABLE givebutter_widgets ENABLE ROW LEVEL SECURITY;

-- Admins can read all widgets (used in admin settings page)
CREATE POLICY "Admins can manage givebutter widgets"
  ON givebutter_widgets
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
        AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- Authenticated users can read active widgets (used on pay dues page)
CREATE POLICY "Authenticated users can read active widgets"
  ON givebutter_widgets
  FOR SELECT
  USING (
    auth.uid() IS NOT NULL
    AND is_active = true
  );
