-- Add org_id to tenant-scoped inventory views.
--
-- Bug: inventory_by_category and container_manifest were created without
-- org_id in the SELECT/GROUP BY, so any query against them returned rows
-- aggregated across ALL orgs — a cross-tenant data leak. The Drizzle
-- schema mirrored the broken DB definitions.
--
-- container_manifest is recreated by 20260429100000 with org_id, but
-- inventory_by_category was not touched there. This migration brings it
-- in line with sibling views (inventory_by_location, inventory_shopping_list)
-- which already include org_id.

-- DROP + CREATE rather than CREATE OR REPLACE because column order changes
-- (org_id is being prepended) and CREATE OR REPLACE rejects re-orderings.
DROP VIEW IF EXISTS "public"."inventory_by_category";

CREATE VIEW "public"."inventory_by_category" AS
SELECT
  org_id,
  category,
  count(*)                                                                 AS item_count,
  sum(quantity_on_hand)                                                    AS total_items,
  sum(CASE WHEN quantity_on_hand < quantity_needed THEN 1 ELSE 0 END)      AS items_to_purchase
FROM inventory_items
GROUP BY org_id, category
ORDER BY org_id, category;
