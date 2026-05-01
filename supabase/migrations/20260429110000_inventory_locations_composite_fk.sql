-- Strengthen the inventory_items → inventory_locations FK to be org-scoped.
-- Without this, the single-column FK on location_id alone allows a row in org A
-- to reference any location_id that exists in the table, including locations
-- belonging to org B — bypassing tenant isolation at the DB level.
-- A composite (org_id, location_id) → (inventory_locations.org_id, id) FK
-- enforces at the DB level that items can only reference locations in the same org.

-- Step 1: Add a unique constraint on inventory_locations(org_id, id) so the
-- composite FK has a valid target.
ALTER TABLE inventory_locations
  ADD CONSTRAINT inventory_locations_org_id_id_key UNIQUE (org_id, id);

-- Step 2: Drop the existing single-column FK.
ALTER TABLE inventory_items
  DROP CONSTRAINT IF EXISTS inventory_items_location_id_fkey;

-- Step 3: Add the org-scoped composite FK.
ALTER TABLE inventory_items
  ADD CONSTRAINT inventory_items_org_location_id_fkey
  FOREIGN KEY (org_id, location_id)
  REFERENCES inventory_locations (org_id, id)
  ON DELETE RESTRICT;
