-- Remove year filter from inventory views to match year-agnostic table
-- (migration 00143 made year nullable; page already queries without year filter)

CREATE OR REPLACE VIEW inventory_by_category AS
SELECT
  category,
  COUNT(*) as item_count,
  SUM(quantity_on_hand) as total_items,
  SUM(CASE WHEN need_to_purchase THEN 1 ELSE 0 END) as items_to_purchase
FROM inventory_items
GROUP BY category
ORDER BY category;

CREATE OR REPLACE VIEW inventory_by_location AS
SELECT
  location,
  COUNT(*) as item_count,
  SUM(quantity_on_hand) as total_items,
  SUM(quantity_on_hand * COALESCE(unit_cost, 0)) as total_value
FROM inventory_items
GROUP BY location
ORDER BY location;
