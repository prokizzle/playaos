-- Migration: Create member checklist feature
-- Personal preparation checklists for members (Pre Departure, Post Event)
-- Mirrors packing list pattern: templated items + custom items, scoped per member per year

-- Template categories
CREATE TABLE checklist_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  sort_order INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Template items (admin-managed)
CREATE TABLE checklist_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id UUID NOT NULL REFERENCES checklist_categories(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  notes TEXT,
  priority TEXT DEFAULT 'nice' CHECK (priority IN ('must', 'nice', 'optional', 'na')),
  first_timer_only BOOLEAN DEFAULT false,
  sort_order INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Per-member completion tracking
CREATE TABLE member_checklist_progress (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  item_id UUID NOT NULL REFERENCES checklist_items(id) ON DELETE CASCADE,
  completed BOOLEAN DEFAULT false,
  year INT NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, item_id, year)
);

-- Custom items added by members
CREATE TABLE member_custom_checklist_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES checklist_categories(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  completed BOOLEAN DEFAULT false,
  year INT NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes
CREATE INDEX idx_member_checklist_progress_user_year ON member_checklist_progress(user_id, year);
CREATE INDEX idx_member_custom_checklist_items_user_year ON member_custom_checklist_items(user_id, year);

-- RLS Policies
ALTER TABLE checklist_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE checklist_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE member_checklist_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE member_custom_checklist_items ENABLE ROW LEVEL SECURITY;

-- Categories and items readable by all authenticated users
CREATE POLICY "Authenticated users can read checklist categories" ON checklist_categories
  FOR SELECT USING (auth.uid() IS NOT NULL);

CREATE POLICY "Authenticated users can read checklist items" ON checklist_items
  FOR SELECT USING (auth.uid() IS NOT NULL);

-- Members manage their own progress
CREATE POLICY "Members can manage own checklist progress" ON member_checklist_progress
  FOR ALL USING (auth.uid() = user_id);

CREATE POLICY "Members can manage own custom checklist items" ON member_custom_checklist_items
  FOR ALL USING (auth.uid() = user_id);

-- Admins can manage categories and items
CREATE POLICY "Admins can manage checklist categories" ON checklist_categories
  FOR ALL USING (is_admin());

CREATE POLICY "Admins can manage checklist items" ON checklist_items
  FOR ALL USING (is_admin());

-- Seed categories
INSERT INTO checklist_categories (name, sort_order) VALUES
  ('Pre Departure', 1),
  ('Post Event', 2);

-- Seed items
INSERT INTO checklist_items (category_id, name, notes, priority, first_timer_only, sort_order)
SELECT c.id, i.name, i.notes, i.priority, i.first_timer_only, i.sort_order
FROM checklist_categories c
JOIN (VALUES
  -- Pre Departure
  ('Pre Departure', 'Review Playa Resources page', NULL, 'must', false, 1),
  ('Pre Departure', 'Get rest before the long drive', 'Most Burning Man related accidents happen from people driving to and from with not enough rest.', 'must', false, 2),
  ('Pre Departure', 'Notify someone of your plans', 'Tell them where you are going, how long you''ll be there, and when to expect you back.', 'must', false, 3),
  ('Pre Departure', 'Make arrangements for pets and plants', NULL, 'must', false, 4),
  ('Pre Departure', 'Save energy — turn off AC, electronics, appliances', NULL, 'must', false, 5),
  ('Pre Departure', 'Set up email auto response', NULL, 'must', false, 6),
  ('Pre Departure', 'Clean out perishables from fridge', NULL, 'nice', false, 7),
  ('Pre Departure', 'Get cash from ATM', 'For ice and other playa purchases.', 'nice', false, 8),
  ('Pre Departure', 'Pay bills', 'Don''t want anything cancelled while away.', 'nice', false, 9),
  ('Pre Departure', 'Print out or download maps, guides, etc.', NULL, 'nice', false, 10),
  ('Pre Departure', 'Charge all batteries', NULL, 'optional', false, 11),
  ('Pre Departure', 'Put mail on hold or arrange for pick-up', 'Especially important if gone longer than a week.', 'optional', false, 12),
  -- Pre Departure — first-timer only
  ('Pre Departure', 'Read the First Timers Guide to Burning Man', 'A good idea to read every year, but essential for your first time.', 'must', true, 13),
  ('Pre Departure', 'Read the Emotional Survival Guide to Burning Man', 'The environment will tax you emotionally and physically. Be prepared.', 'must', true, 14),
  ('Pre Departure', 'Watch the Newbie Orientation video', 'A 2-hour orientation covering everything you need to know.', 'must', true, 15),
  -- Post Event
  ('Post Event', 'Dispose of trash properly', 'Don''t dump anywhere — use proper disposal and recycling drop-off centers along routes from Black Rock City.', 'must', false, 1),
  ('Post Event', 'Allow at least 2 days before taking on responsibilities', 'It takes a while to get back into the swing of the real world.', 'must', false, 2),
  ('Post Event', 'Read the Post-Playa Decompression Guide', 'Rule #1: Wait three weeks before making any life-changing decisions.', 'must', false, 3),
  ('Post Event', 'Spray club soda to remove alkaline dust from car', 'Club soda cuts through playa dust. Spray and wipe.', 'must', false, 4),
  ('Post Event', 'Clean clothing and shoes ASAP', 'Add white vinegar to your laundry in addition to detergent.', 'must', false, 5),
  ('Post Event', 'Clean your bike thoroughly', 'Pull it apart, clean the moving bits, grease them up, and reassemble.', 'must', false, 6),
  ('Post Event', 'Reflect on life lessons from the burn', 'Think about how your life has changed and what you want to integrate into daily life.', 'nice', false, 7),
  ('Post Event', 'Cope with post-Burning Man blues', 'It''s normal to feel emotionally hungover. Give yourself grace.', 'nice', false, 8),
  ('Post Event', 'Take care of playa re-entry', 'Be gentle with yourself and others. Fuses run short when everyone is exhausted.', 'nice', false, 9)
) AS i(category, name, notes, priority, first_timer_only, sort_order)
ON c.name = i.category;
