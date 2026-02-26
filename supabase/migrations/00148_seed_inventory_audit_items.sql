-- Seed inventory items for upcoming audit
-- Quantities are 0 — audit will fill in actual counts
-- Notes capture action items and questions from the planning list

-- =============================================================================
-- CHILLY (Kitchen)
-- =============================================================================

-- Kitchen supplies & equipment
INSERT INTO inventory_items (name, category, location, quantity_on_hand, quantity_needed, notes, need_to_purchase) VALUES
  ('Flat Top Griddles', 'kitchen', 'chilly', 0, 0, 'Count total. LABEL which is vegan/gluten-free dedicated.', false),
  ('Grills', 'kitchen', 'chilly', 0, 0, 'Count total. LABEL which is vegan/gluten-free dedicated.', false),
  ('Griddle irons - standard', 'kitchen', 'chilly', 0, 0, 'Count each kind separately during audit.', false),
  ('Griddle irons - Belgian', 'kitchen', 'chilly', 0, 0, 'Count each kind separately during audit.', false),
  ('Griddle irons - mini', 'kitchen', 'chilly', 0, 0, 'Count each kind separately during audit.', false),
  ('Spices (assorted)', 'kitchen', 'chilly', 0, 0, 'Full inventory of all spices needed.', false),
  ('Cleaning Supplies', 'kitchen', 'chilly', 0, 0, 'Full inventory of all cleaning supplies.', false),
  ('Kitchen Utensils & Supplies', 'kitchen', 'chilly', 0, 0, 'Full inventory of all kitchen supplies.', false),
  ('Metal Racks - Large', 'kitchen', 'chilly', 0, 0, 'Count and note sizes. Assess if any need replacement.', false),
  ('Metal Racks - Small', 'kitchen', 'chilly', 0, 0, 'Count and note sizes. Assess if any need replacement.', false),
  ('Counters / Prep Tables', 'kitchen', 'chilly', 0, 0, 'Assess: keep counters or replace with tables? Note sizes needed.', false),
  ('Coolers', 'kitchen', 'chilly', 0, 0, 'Count all coolers. MOVE ALL TO NEW STORAGE CONTAINER after audit.', false);

-- Furniture in Chilly
INSERT INTO inventory_items (name, category, location, quantity_on_hand, quantity_needed, notes, need_to_purchase) VALUES
  ('Tables (Chilly)', 'infrastructure', 'chilly', 0, 0, 'Count all tables in Chilly area.', false),
  ('Benches', 'infrastructure', 'chilly', 0, 0, 'Count all benches.', false);

-- Safety & Office
INSERT INTO inventory_items (name, category, location, quantity_on_hand, quantity_needed, notes, need_to_purchase) VALUES
  ('First Aid Kit', 'safety', 'chilly', 0, 0, 'Check contents and expiration dates.', false),
  ('Fire Blankets', 'safety', 'chilly', 0, 0, 'Count and check condition.', false),
  ('Fire Extinguishers', 'safety', 'chilly', 0, 0, 'Count and check expiration/inspection dates.', false),
  ('Office Supplies', 'other', 'chilly', 0, 0, 'Inventory pens, paper, tape, etc.', false);

-- =============================================================================
-- CONTAINER B1
-- =============================================================================

-- Tools
INSERT INTO inventory_items (name, category, location, quantity_on_hand, quantity_needed, notes, need_to_purchase) VALUES
  ('Drills', 'tools', 'container_b1', 0, 0, 'Count drills vs impact drivers separately.', false),
  ('Impact Drivers', 'tools', 'container_b1', 0, 0, 'Count drills vs impact drivers separately.', false),
  ('Lag Head Screws / Bolts', 'tools', 'container_b1', 0, 0, 'Count how many we have.', false),
  ('Lag Screw Sockets', 'tools', 'container_b1', 0, 0, 'Count how many we have vs how many we need.', false),
  ('General Tools (assorted)', 'tools', 'container_b1', 0, 0, 'Full tool inventory needed.', false);

-- Lighting
INSERT INTO inventory_items (name, category, location, quantity_on_hand, quantity_needed, notes, need_to_purchase) VALUES
  ('String Lights', 'decor', 'container_b1', 0, 0, 'Count total strands and test which ones work.', false),
  ('Road Rope Light', 'decor', 'container_b1', 0, 0, 'Count length/sections available.', false),
  ('Flood Lights - Color', 'power', 'container_b1', 0, 0, 'Count color vs white separately.', false),
  ('Flood Lights - White', 'power', 'container_b1', 0, 0, 'Count color vs white separately.', false);

-- Wafflolympics & Events
INSERT INTO inventory_items (name, category, location, quantity_on_hand, quantity_needed, notes, need_to_purchase) VALUES
  ('Wafflolympics Sign', 'decor', 'container_b1', 0, 0, 'Note size/condition.', false),
  ('Wafflolympics Flags', 'decor', 'container_b1', 0, 0, 'Count and note sizes.', false);

-- Laundry / Textiles
INSERT INTO inventory_items (name, category, location, quantity_on_hand, quantity_needed, notes, need_to_purchase) VALUES
  ('Referee Jerseys', 'swag', 'container_b1', 0, 0, 'Count and assess condition. Laundry needed?', false),
  ('Table Cloths', 'decor', 'container_b1', 0, 0, 'Count and assess condition. Laundry needed?', false);

-- =============================================================================
-- CONTAINER B2
-- =============================================================================

INSERT INTO inventory_items (name, category, location, quantity_on_hand, quantity_needed, notes, need_to_purchase) VALUES
  ('Inflatables - Purple', 'decor', 'container_b2', 0, 0, 'KEEP purple inflatables. Toss all others.', false),
  ('Inflatables - Other', 'decor', 'container_b2', 0, 0, 'TOSS all non-purple inflatables.', false),
  ('Couches', 'infrastructure', 'container_b2', 0, 0, 'Count total. Plan to replace inflatables with more couches.', true),
  ('Tables (B2)', 'infrastructure', 'container_b2', 0, 0, 'Count all. Do we need this many?', false),
  ('Paper Lanterns', 'decor', 'container_b2', 0, 0, 'Count total. Can we toss these?', false),
  ('Poles - Good Condition', 'infrastructure', 'container_b2', 0, 0, 'Count each kind. Keep good ones only.', false),
  ('Poles - Dented', 'infrastructure', 'container_b2', 0, 0, 'Count dented poles. TOSS these.', false);
