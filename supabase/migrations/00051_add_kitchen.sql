-- Migration: Kitchen & Meal Operations
-- Phase 3: Advanced planning for the kitchen team

-- Menu items for specific days/meals
CREATE TABLE IF NOT EXISTS menu_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  year INTEGER NOT NULL DEFAULT EXTRACT(YEAR FROM NOW()),
  date DATE NOT NULL,
  meal_type TEXT NOT NULL CHECK (meal_type IN ('breakfast', 'lunch', 'dinner', 'snack')),
  name TEXT NOT NULL,
  description TEXT,
  is_vegan BOOLEAN DEFAULT false,
  is_vegetarian BOOLEAN DEFAULT false,
  is_gluten_free BOOLEAN DEFAULT false,
  created_by UUID REFERENCES profiles(id),
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Ingredients for menu items with quantity estimates
CREATE TABLE IF NOT EXISTS menu_ingredients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  menu_item_id UUID NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  ingredient TEXT NOT NULL,
  quantity_per_person DECIMAL(10,2),
  unit TEXT, -- e.g., 'oz', 'cups', 'each', 'lbs'
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Daily kitchen notes and allergy alerts
CREATE TABLE IF NOT EXISTS kitchen_daily_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  year INTEGER NOT NULL DEFAULT EXTRACT(YEAR FROM NOW()),
  date DATE NOT NULL,
  headcount_estimate INTEGER,
  vegan_count INTEGER,
  vegetarian_count INTEGER,
  gluten_free_count INTEGER,
  notes TEXT,
  created_by UUID REFERENCES profiles(id),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(year, date)
);

-- View for aggregating dietary restrictions present on each day
-- Uses dietary_restrictions array and has_epipen for allergy tracking
CREATE OR REPLACE VIEW kitchen_allergy_alerts AS
SELECT
  p.arrival_date::date as date,
  EXTRACT(YEAR FROM p.arrival_date) as year,
  ARRAY_AGG(DISTINCT restriction) FILTER (WHERE restriction IS NOT NULL) as dietary_restrictions,
  COUNT(DISTINCT p.id) FILTER (WHERE p.has_epipen = true) as epipen_count,
  COUNT(DISTINCT p.id) as total_with_restrictions
FROM profiles p
CROSS JOIN LATERAL unnest(p.dietary_restrictions) AS restriction
WHERE p.arrival_date IS NOT NULL
  AND p.dietary_restrictions IS NOT NULL
  AND array_length(p.dietary_restrictions, 1) > 0
GROUP BY p.arrival_date::date, EXTRACT(YEAR FROM p.arrival_date);

-- RLS Policies
ALTER TABLE menu_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_ingredients ENABLE ROW LEVEL SECURITY;
ALTER TABLE kitchen_daily_notes ENABLE ROW LEVEL SECURITY;

-- Menu items: visible to all authenticated, editable by admins
DROP POLICY IF EXISTS "Menu items visible to authenticated" ON menu_items;
CREATE POLICY "Menu items visible to authenticated"
  ON menu_items
  FOR SELECT
  TO authenticated
  USING (is_active = true);

DROP POLICY IF EXISTS "Admins can manage menu items" ON menu_items;
CREATE POLICY "Admins can manage menu items"
  ON menu_items
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- Menu ingredients: same as menu items
DROP POLICY IF EXISTS "Menu ingredients visible to authenticated" ON menu_ingredients;
CREATE POLICY "Menu ingredients visible to authenticated"
  ON menu_ingredients
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Admins can manage menu ingredients" ON menu_ingredients;
CREATE POLICY "Admins can manage menu ingredients"
  ON menu_ingredients
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- Kitchen daily notes: admin only
DROP POLICY IF EXISTS "Admins can manage kitchen notes" ON kitchen_daily_notes;
CREATE POLICY "Admins can manage kitchen notes"
  ON kitchen_daily_notes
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
CREATE INDEX IF NOT EXISTS idx_menu_items_year_date ON menu_items(year, date);
CREATE INDEX IF NOT EXISTS idx_menu_items_meal ON menu_items(meal_type);
CREATE INDEX IF NOT EXISTS idx_menu_ingredients_item ON menu_ingredients(menu_item_id);
CREATE INDEX IF NOT EXISTS idx_kitchen_daily_notes_date ON kitchen_daily_notes(year, date);

-- Comments
COMMENT ON TABLE menu_items IS 'Menu items for specific days and meals';
COMMENT ON TABLE menu_ingredients IS 'Ingredients for menu items with quantity estimates';
COMMENT ON TABLE kitchen_daily_notes IS 'Daily notes and headcount estimates for kitchen';
COMMENT ON VIEW kitchen_allergy_alerts IS 'Aggregated dietary restrictions and epipen alerts by day';
