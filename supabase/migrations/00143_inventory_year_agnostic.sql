-- Make inventory_items year-agnostic and add audit timestamps
-- Inventory items persist across years; audits are timestamped

-- Make year nullable (will be phased out - existing data still has year values)
ALTER TABLE inventory_items ALTER COLUMN year DROP NOT NULL;

-- Add audit timestamp columns
ALTER TABLE inventory_items ADD COLUMN IF NOT EXISTS last_audited_at TIMESTAMPTZ;
ALTER TABLE inventory_items ADD COLUMN IF NOT EXISTS audited_by UUID REFERENCES profiles(id);
