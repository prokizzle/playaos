-- Create org-scoped inventory_locations table
CREATE TABLE inventory_locations (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  slug text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, slug)
);

CREATE INDEX idx_inventory_locations_org ON inventory_locations (org_id);

-- Seed default locations for the Waffles org only.
-- These are Burning-Man-camp-specific locations that don't apply to other tenants.
-- New orgs configure their own location catalog via the admin UI.
INSERT INTO inventory_locations (org_id, name, slug, sort_order)
SELECT o.id, loc.name, loc.slug, loc.sort_order
FROM organizations o
CROSS JOIN (VALUES
  ('Container B1',    'container_b1',  1),
  ('Container B2',    'container_b2',  2),
  ('Container B3',    'container_b3',  3),
  ('Chilly (Kitchen)','chilly',         4),
  ('Storage Unit',    'storage_unit',  5),
  ('Personal/Member', 'personal',      6),
  ('On-site',         'onsite',        7),
  ('Off-site',        'offsite',       8),
  ('Unknown',         'unknown',       9)
) AS loc(name, slug, sort_order)
WHERE o.slug = 'waffles';

-- Ensure every org with inventory_items has at minimum an 'Unknown' location.
-- Without this, the backfill UPDATE below no-ops for non-waffles orgs and
-- the SET NOT NULL on location_id fails. Idempotent via UNIQUE(org_id, slug).
INSERT INTO inventory_locations (org_id, name, slug, sort_order)
SELECT DISTINCT ii.org_id, 'Unknown', 'unknown', 999
FROM inventory_items ii
WHERE NOT EXISTS (
  SELECT 1 FROM inventory_locations il
  WHERE il.org_id = ii.org_id AND il.slug = 'unknown'
)
ON CONFLICT (org_id, slug) DO NOTHING;

-- Add location_id column to inventory_items
ALTER TABLE inventory_items ADD COLUMN location_id uuid;

-- Populate location_id from the seeded rows
UPDATE inventory_items ii
SET location_id = il.id
FROM inventory_locations il
WHERE il.org_id = ii.org_id
  AND il.slug = ii.location::text;

-- Default any unmapped items to 'unknown' for their org. Combined with the
-- "Unknown for every org" seed above, this guarantees every inventory_items
-- row gets a location_id before the SET NOT NULL below.
UPDATE inventory_items ii
SET location_id = il.id
FROM inventory_locations il
WHERE il.org_id = ii.org_id
  AND il.slug = 'unknown'
  AND ii.location_id IS NULL;

ALTER TABLE inventory_items ALTER COLUMN location_id SET NOT NULL;

ALTER TABLE inventory_items
  ADD CONSTRAINT inventory_items_location_id_fkey
  FOREIGN KEY (location_id) REFERENCES inventory_locations(id) ON DELETE RESTRICT;

-- Drop views that reference the enum before dropping the column/enum
DROP VIEW IF EXISTS container_manifest;
DROP VIEW IF EXISTS inventory_by_location;
DROP VIEW IF EXISTS inventory_shopping_list;

-- Drop old enum-typed column and its indexes
DROP INDEX IF EXISTS idx_inventory_items_location;
DROP INDEX IF EXISTS idx_inventory_load_order;

ALTER TABLE inventory_items DROP COLUMN location;

-- New indexes on the FK column
CREATE INDEX idx_inventory_items_location_id ON inventory_items (location_id);
CREATE INDEX idx_inventory_load_order ON inventory_items (location_id, packing_priority);

-- Drop the enum now that no columns reference it
DROP TYPE inventory_location;

-- Recreate views using a JOIN to get the slug as 'location'
CREATE VIEW container_manifest AS
SELECT
  i.org_id,
  i.id,
  i.name,
  il.slug AS location,
  i.quantity_on_hand,
  i.condition_status,
  i.packing_priority,
  i.load_last,
  i.usage_category,
  CASE
    WHEN i.load_last = true THEN 'LOAD LAST - Keep Accessible'
    WHEN i.packing_priority < 25 THEN 'Load First'
    WHEN i.packing_priority < 75 THEN 'Normal'
    ELSE 'Load Near End'
  END AS load_instruction
FROM inventory_items i
JOIN inventory_locations il ON il.id = i.location_id
WHERE i.year::numeric = EXTRACT(year FROM CURRENT_DATE)
  AND il.slug <> 'unknown'
ORDER BY i.org_id, il.slug, i.packing_priority, i.name;

CREATE VIEW inventory_by_location AS
SELECT
  i.org_id,
  il.slug                                                           AS location,
  count(*)                                                          AS item_count,
  sum(i.quantity_on_hand)                                          AS total_items,
  sum(i.quantity_on_hand::numeric * COALESCE(i.unit_cost, 0))     AS total_value
FROM inventory_items i
JOIN inventory_locations il ON il.id = i.location_id
GROUP BY i.org_id, il.slug
ORDER BY i.org_id, il.slug;

CREATE VIEW inventory_shopping_list AS
SELECT
  i.id,
  i.org_id,
  i.name,
  i.category,
  i.quantity_on_hand,
  i.quantity_needed,
  GREATEST(0, i.quantity_needed - i.quantity_on_hand)                                           AS quantity_to_buy,
  i.unit_cost,
  GREATEST(0, i.quantity_needed - i.quantity_on_hand)::numeric * COALESCE(i.unit_cost, 0)      AS estimated_cost,
  i.purchase_url,
  i.notes,
  il.slug                                                                                        AS location,
  al.audited_at                                                                                  AS last_audited_at,
  al.audited_by                                                                                  AS last_audited_by
FROM inventory_items i
JOIN inventory_locations il ON il.id = i.location_id
LEFT JOIN LATERAL (
  SELECT inventory_audit_logs.audited_at, inventory_audit_logs.audited_by
  FROM inventory_audit_logs
  WHERE inventory_audit_logs.item_id = i.id
  ORDER BY inventory_audit_logs.audited_at DESC
  LIMIT 1
) al ON true
WHERE i.quantity_on_hand < i.quantity_needed
ORDER BY i.category, i.name;
