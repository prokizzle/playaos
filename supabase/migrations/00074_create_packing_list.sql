-- Migration: Create packing list feature for members
-- Allows members to track their Burning Man packing progress
-- Based on spreadsheet columns: Category, Priority, Status, Cost, Item, Buy Location, Notes

-- Categories for packing list items
CREATE TABLE packing_list_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  sort_order INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Default packing list items (template for all members)
CREATE TABLE packing_list_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id UUID NOT NULL REFERENCES packing_list_categories(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  priority TEXT DEFAULT 'nice' CHECK (priority IN ('must', 'nice', 'optional', 'na')),
  cost TEXT,
  buy_location TEXT,
  notes TEXT,
  sort_order INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Member's packing progress (tracks status for each default item)
CREATE TABLE member_packing_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  item_id UUID NOT NULL REFERENCES packing_list_items(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'review' CHECK (status IN ('review', 'camp_has', 'have', 'need', 'packed')),
  member_notes TEXT,
  year INT NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, item_id, year)
);

-- Custom items added by members
CREATE TABLE member_custom_packing_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES packing_list_categories(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  priority TEXT DEFAULT 'nice' CHECK (priority IN ('must', 'nice', 'optional', 'na')),
  status TEXT NOT NULL DEFAULT 'need' CHECK (status IN ('review', 'camp_has', 'have', 'need', 'packed')),
  cost TEXT,
  buy_location TEXT,
  notes TEXT,
  year INT NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes
CREATE INDEX idx_member_packing_items_user_year ON member_packing_items(user_id, year);
CREATE INDEX idx_member_custom_packing_items_user_year ON member_custom_packing_items(user_id, year);

-- RLS Policies
ALTER TABLE packing_list_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE packing_list_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE member_packing_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE member_custom_packing_items ENABLE ROW LEVEL SECURITY;

-- Categories and items are readable by all authenticated users
CREATE POLICY "Authenticated users can read categories" ON packing_list_categories
  FOR SELECT USING (auth.uid() IS NOT NULL);

CREATE POLICY "Authenticated users can read items" ON packing_list_items
  FOR SELECT USING (auth.uid() IS NOT NULL);

-- Members can manage their own packing items
CREATE POLICY "Members can manage own packing items" ON member_packing_items
  FOR ALL USING (auth.uid() = user_id);

CREATE POLICY "Members can manage own custom items" ON member_custom_packing_items
  FOR ALL USING (auth.uid() = user_id);

-- Admins can manage categories and items
CREATE POLICY "Admins can manage categories" ON packing_list_categories
  FOR ALL USING (is_admin());

CREATE POLICY "Admins can manage items" ON packing_list_items
  FOR ALL USING (is_admin());

-- Seed default categories (matching the spreadsheet)
INSERT INTO packing_list_categories (name, sort_order) VALUES
  ('Shelter & Sleeping', 1),
  ('Clothing', 2),
  ('Footwear', 3),
  ('Sun & Dust Protection', 4),
  ('Hydration & Food', 5),
  ('Lighting', 6),
  ('Hygiene & Health', 7),
  ('Tools & Supplies', 8),
  ('Electronics', 9),
  ('Transportation', 10),
  ('Fun & Expression', 11),
  ('Documents & Money', 12),
  ('Other', 99);

-- Seed a few essential items (admins can add more via admin panel or import)
INSERT INTO packing_list_items (category_id, name, priority, cost, buy_location, notes, sort_order)
SELECT c.id, i.name, i.priority, i.cost, i.buy_location, i.notes, i.sort_order
FROM packing_list_categories c
JOIN (VALUES
  -- Shelter & Sleeping
  ('Shelter & Sleeping', 'Tent', 'must', NULL, NULL, 'Your home for the week', 1),
  ('Shelter & Sleeping', 'Sleeping bag', 'must', NULL, NULL, 'Nights get cold (40s-50s)', 2),
  ('Shelter & Sleeping', 'Sleeping pad/air mattress', 'must', NULL, NULL, 'Insulation from ground', 3),
  ('Shelter & Sleeping', 'Pillow', 'nice', NULL, NULL, NULL, 4),
  ('Shelter & Sleeping', 'Earplugs', 'must', '$5', 'Amazon', 'Essential for sleep', 5),
  ('Shelter & Sleeping', 'Eye mask', 'nice', '$10', 'Amazon', 'Block early sun', 6),

  -- Clothing
  ('Clothing', 'Daytime clothes (light, breathable)', 'must', NULL, NULL, 'Hot during day', 1),
  ('Clothing', 'Warm layers (fleece/jacket)', 'must', NULL, NULL, 'Cold at night', 2),
  ('Clothing', 'Hat/head covering', 'must', NULL, NULL, 'Sun protection', 3),
  ('Clothing', 'Bandana/buff', 'must', '$15', 'Amazon', 'Dust protection', 4),
  ('Clothing', 'Costumes/fun outfits', 'nice', NULL, NULL, 'Express yourself!', 5),

  -- Sun & Dust Protection
  ('Sun & Dust Protection', 'Goggles', 'must', '$20', 'Amazon', 'For dust storms', 1),
  ('Sun & Dust Protection', 'Sunglasses', 'must', NULL, NULL, 'UV protection', 2),
  ('Sun & Dust Protection', 'Sunscreen (SPF 30+)', 'must', '$15', 'Target', 'Reapply often', 3),
  ('Sun & Dust Protection', 'Lip balm with SPF', 'must', '$5', 'Target', NULL, 4),
  ('Sun & Dust Protection', 'Dust mask/N95', 'must', '$10', 'Amazon', 'Breathing protection', 5),

  -- Hydration & Food
  ('Hydration & Food', 'Water bottles/hydration pack', 'must', NULL, NULL, 'Stay hydrated!', 1),
  ('Hydration & Food', 'Electrolyte packets', 'must', '$20', 'Amazon', 'Replace electrolytes', 2),
  ('Hydration & Food', 'Reusable cup', 'must', '$5', NULL, 'For gifted drinks', 3),
  ('Hydration & Food', 'Snacks', 'nice', NULL, NULL, 'Easy energy', 4),

  -- Lighting
  ('Lighting', 'Headlamp', 'must', '$25', 'Amazon', 'Hands-free light', 1),
  ('Lighting', 'LED lights for body', 'must', '$15', 'Amazon', 'Be visible at night!', 2),
  ('Lighting', 'Bike lights', 'must', '$20', 'Amazon', 'If bringing a bike', 3),
  ('Lighting', 'Extra batteries', 'must', '$10', 'Amazon', NULL, 4),

  -- Hygiene & Health
  ('Hygiene & Health', 'Baby wipes', 'must', '$15', 'Target', 'Essential for cleaning', 1),
  ('Hygiene & Health', 'Hand sanitizer', 'must', '$5', 'Target', NULL, 2),
  ('Hygiene & Health', 'Prescription meds', 'must', NULL, NULL, 'Bring extra!', 3),
  ('Hygiene & Health', 'First aid kit', 'must', '$20', 'Amazon', NULL, 4),
  ('Hygiene & Health', 'Pain relievers', 'must', '$10', 'Target', 'Advil/Tylenol', 5),
  ('Hygiene & Health', 'Lotion/moisturizer', 'must', '$10', 'Target', 'Combat dry skin', 6),
  ('Hygiene & Health', 'Toilet paper', 'nice', '$10', 'Target', 'Portos run out', 7),

  -- Electronics
  ('Electronics', 'Phone charger', 'must', NULL, NULL, NULL, 1),
  ('Electronics', 'Portable battery pack', 'must', '$30', 'Amazon', 'No outlets on playa', 2),

  -- Documents & Money
  ('Documents & Money', 'ID/drivers license', 'must', NULL, NULL, NULL, 1),
  ('Documents & Money', 'Burning Man ticket', 'must', NULL, NULL, 'Print or screenshot', 2),
  ('Documents & Money', 'Vehicle pass', 'must', NULL, NULL, 'If driving in', 3),
  ('Documents & Money', 'Cash', 'nice', NULL, NULL, 'For ice/coffee camps', 4)
) AS i(category, name, priority, cost, buy_location, notes, sort_order)
ON c.name = i.category;

COMMENT ON TABLE packing_list_items IS 'Default packing list items from Burning Man packing spreadsheet';
COMMENT ON TABLE member_packing_items IS 'Tracks member progress on packing list items';
COMMENT ON TABLE member_custom_packing_items IS 'Custom items added by members';
