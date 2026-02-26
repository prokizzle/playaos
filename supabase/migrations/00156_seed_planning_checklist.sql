-- Seed high-level planning checklist with parent/child hierarchy
-- These are work-breakdown items, not day-specific build tasks

-- =============================================================================
-- TRANSPORTATION & EQUIPMENT (top-level)
-- =============================================================================

WITH parent AS (
  INSERT INTO tasks (title, team, phase, priority, sort_order, year)
  VALUES ('Transportation & Equipment', 'logistics', 'pre_event', 'high', 10, 2026)
  RETURNING id
)
INSERT INTO tasks (title, team, phase, priority, sort_order, parent_task_id, year)
SELECT title, team::task_team, 'pre_event', priority::task_priority, sort_order, parent.id, 2026
FROM parent, (VALUES
  ('Shipping Containers', 'logistics', 'high', 10),
  ('Storage - Misc', 'logistics', 'medium', 20),
  ('Truck Rental', 'logistics', 'high', 30),
  ('Truck Fuel', 'logistics', 'high', 40),
  ('Drivers Accommodations', 'logistics', 'high', 50),
  ('Driver Per Diem', 'logistics', 'medium', 60),
  ('Shade Structure - Rental', 'infrastructure', 'high', 70),
  ('Vehicle/Equipment Maintenance', 'logistics', 'medium', 80),
  ('Equipment Rental - Misc', 'logistics', 'medium', 90),
  ('Sound', 'entertainment', 'high', 100),
  ('Lighting', 'power', 'medium', 110),
  ('Power', 'power', 'high', 120),
  ('Fuel', 'power', 'high', 130),
  ('Fresh Water', 'water', 'high', 140),
  ('Grey/Black Pumping', 'water', 'high', 150),
  ('Porto', 'logistics', 'high', 160),
  ('Trash', 'logistics', 'medium', 170),
  ('Showers', 'water', 'high', 180),
  ('Equipment & Infrastructure Purchases', 'infrastructure', 'high', 190),
  ('Prep/Post', 'logistics', 'medium', 200)
) AS items(title, team, priority, sort_order);

-- =============================================================================
-- EXPERIENCE (top-level)
-- =============================================================================

WITH parent AS (
  INSERT INTO tasks (title, team, phase, priority, sort_order, year)
  VALUES ('Experience', 'entertainment', 'pre_event', 'high', 20, 2026)
  RETURNING id
)
INSERT INTO tasks (title, team, phase, priority, sort_order, parent_task_id, year)
SELECT title, team::task_team, 'pre_event', priority::task_priority, sort_order, parent.id, 2026
FROM parent, (VALUES
  ('Bar', 'entertainment', 'high', 10),
  ('Decoration', 'entertainment', 'medium', 20),
  ('Meal Plan', 'kitchen', 'high', 30),
  ('Kitchen supplies (pantry, etc)', 'kitchen', 'high', 40),
  ('Swag', 'entertainment', 'medium', 50)
) AS items(title, team, priority, sort_order);

-- =============================================================================
-- G&A (top-level)
-- =============================================================================

WITH parent AS (
  INSERT INTO tasks (title, team, phase, priority, sort_order, year)
  VALUES ('G&A', 'general', 'pre_event', 'high', 30, 2026)
  RETURNING id
)
INSERT INTO tasks (title, team, phase, priority, sort_order, parent_task_id, year)
SELECT title, team::task_team, 'pre_event', priority::task_priority, sort_order, parent.id, 2026
FROM parent, (VALUES
  ('General/Misc', 'general', 'medium', 10),
  ('Admin', 'general', 'high', 20)
) AS items(title, team, priority, sort_order);

-- G&A > Power (nested under G&A)
WITH ga AS (
  SELECT id FROM tasks WHERE title = 'G&A' AND year = 2026 AND parent_task_id IS NULL
),
power_parent AS (
  INSERT INTO tasks (title, team, phase, priority, sort_order, parent_task_id, year)
  SELECT 'Power', 'power', 'pre_event', 'high', 30, ga.id, 2026
  FROM ga
  RETURNING id
)
INSERT INTO tasks (title, team, phase, priority, sort_order, parent_task_id, year)
SELECT title, team::task_team, 'pre_event', priority::task_priority, sort_order, power_parent.id, 2026
FROM power_parent, (VALUES
  ('Generator', 'power', 'high', 10),
  ('Distro/Cabling', 'power', 'high', 20),
  ('Fuel', 'power', 'high', 30),
  ('Layout', 'power', 'medium', 40)
) AS items(title, team, priority, sort_order);
