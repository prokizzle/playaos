-- Add audit tracking columns to inventory_items
ALTER TABLE inventory_items
  ADD COLUMN IF NOT EXISTS last_audited_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_audited_by uuid REFERENCES profiles(id);

CREATE INDEX IF NOT EXISTS idx_inventory_items_last_audited ON inventory_items(last_audited_at);
