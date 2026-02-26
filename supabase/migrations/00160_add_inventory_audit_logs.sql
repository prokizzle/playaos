-- Migration: Add inventory audit logs table and update shopping list view
-- Moves audit tracking from flat columns on inventory_items to a dedicated
-- log table, providing a paper trail of audit observations (damaged, missing).
-- Also replaces the need_to_purchase boolean with a computed shopping list
-- derived from quantity_on_hand < quantity_needed.

-- 1. Create the audit logs table
CREATE TABLE IF NOT EXISTS inventory_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  quantity_on_hand INTEGER NOT NULL,
  quantity_damaged INTEGER NOT NULL DEFAULT 0,
  quantity_missing INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  audited_by UUID REFERENCES profiles(id),
  audited_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_audit_logs_item ON inventory_audit_logs(item_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_audited_at ON inventory_audit_logs(audited_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_item_audited ON inventory_audit_logs(item_id, audited_at DESC);

-- RLS
ALTER TABLE inventory_audit_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can manage audit logs"
  ON inventory_audit_logs
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

CREATE POLICY "Members can view audit logs"
  ON inventory_audit_logs
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('member', 'admin', 'super_admin')
    )
  );

-- 2. Migrate existing audit data into the new table
INSERT INTO inventory_audit_logs (item_id, quantity_on_hand, quantity_damaged, quantity_missing, audited_by, audited_at)
SELECT
  id,
  quantity_on_hand,
  0,
  0,
  last_audited_by,
  last_audited_at
FROM inventory_items
WHERE last_audited_at IS NOT NULL;

-- 3. Drop the old audit columns from inventory_items
ALTER TABLE inventory_items
  DROP COLUMN IF EXISTS last_audited_at,
  DROP COLUMN IF EXISTS last_audited_by;

DROP INDEX IF EXISTS idx_inventory_items_last_audited;

-- 4. Drop views that depend on need_to_purchase before dropping the column
DROP VIEW IF EXISTS inventory_shopping_list;
DROP VIEW IF EXISTS inventory_by_category;

-- 5. Drop need_to_purchase column (replaced by computed quantity_on_hand < quantity_needed)
DROP INDEX IF EXISTS idx_inventory_items_need_purchase;

ALTER TABLE inventory_items
  DROP COLUMN IF EXISTS need_to_purchase;

-- 6. Recreate shopping list view as fully computed
CREATE OR REPLACE VIEW inventory_shopping_list AS
SELECT
  i.id,
  i.name,
  i.category,
  i.quantity_on_hand,
  i.quantity_needed,
  GREATEST(0, i.quantity_needed - i.quantity_on_hand) AS quantity_to_buy,
  i.unit_cost,
  GREATEST(0, i.quantity_needed - i.quantity_on_hand) * COALESCE(i.unit_cost, 0) AS estimated_cost,
  i.purchase_url,
  i.notes,
  i.location,
  al.audited_at AS last_audited_at,
  al.audited_by AS last_audited_by
FROM inventory_items i
LEFT JOIN LATERAL (
  SELECT audited_at, audited_by
  FROM inventory_audit_logs
  WHERE item_id = i.id
  ORDER BY audited_at DESC
  LIMIT 1
) al ON TRUE
WHERE i.quantity_on_hand < i.quantity_needed
ORDER BY i.category, i.name;

-- 7. Recreate by-category view (remove need_to_purchase reference)
CREATE OR REPLACE VIEW inventory_by_category AS
SELECT
  category,
  COUNT(*) AS item_count,
  SUM(quantity_on_hand) AS total_items,
  SUM(CASE WHEN quantity_on_hand < quantity_needed THEN 1 ELSE 0 END) AS items_to_purchase
FROM inventory_items
GROUP BY category
ORDER BY category;
