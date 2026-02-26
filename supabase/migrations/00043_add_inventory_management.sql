-- Migration: Add Inventory Management
-- Phase 2: Replaces "Inventory" tabs (Chilly, Infrastructure) for tracking camp assets

-- Inventory categories
CREATE TYPE inventory_category AS ENUM (
  'infrastructure',
  'kitchen',
  'power',
  'water',
  'swag',
  'tools',
  'safety',
  'decor',
  'other'
);

-- Storage locations
CREATE TYPE inventory_location AS ENUM (
  'container_b1',
  'container_b2',
  'chilly',
  'storage_unit',
  'personal',
  'onsite',
  'offsite',
  'unknown'
);

-- Inventory items table
CREATE TABLE IF NOT EXISTS inventory_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT,
  category inventory_category NOT NULL DEFAULT 'other',
  quantity_on_hand INTEGER NOT NULL DEFAULT 0,
  quantity_needed INTEGER DEFAULT 0,
  location inventory_location NOT NULL DEFAULT 'unknown',
  need_to_purchase BOOLEAN NOT NULL DEFAULT FALSE,
  unit_cost DECIMAL(10, 2),
  purchase_url TEXT,
  notes TEXT,
  year INTEGER NOT NULL DEFAULT EXTRACT(YEAR FROM CURRENT_DATE),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Inventory transactions (check-in/check-out during build/strike)
CREATE TABLE IF NOT EXISTS inventory_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  transaction_type TEXT NOT NULL CHECK (transaction_type IN ('check_out', 'check_in', 'adjustment', 'loss', 'purchase')),
  quantity INTEGER NOT NULL,
  previous_quantity INTEGER NOT NULL,
  new_quantity INTEGER NOT NULL,
  performed_by UUID REFERENCES profiles(id),
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- View for procurement/shopping list
CREATE OR REPLACE VIEW inventory_shopping_list AS
SELECT
  id,
  name,
  category,
  quantity_on_hand,
  quantity_needed,
  quantity_needed - quantity_on_hand as quantity_to_buy,
  unit_cost,
  (quantity_needed - quantity_on_hand) * COALESCE(unit_cost, 0) as estimated_cost,
  purchase_url,
  notes
FROM inventory_items
WHERE need_to_purchase = TRUE
  AND quantity_needed > quantity_on_hand
ORDER BY category, name;

-- View for inventory by location
CREATE OR REPLACE VIEW inventory_by_location AS
SELECT
  location,
  COUNT(*) as item_count,
  SUM(quantity_on_hand) as total_items,
  SUM(quantity_on_hand * COALESCE(unit_cost, 0)) as total_value
FROM inventory_items
WHERE year = EXTRACT(YEAR FROM CURRENT_DATE)
GROUP BY location
ORDER BY location;

-- View for inventory by category
CREATE OR REPLACE VIEW inventory_by_category AS
SELECT
  category,
  COUNT(*) as item_count,
  SUM(quantity_on_hand) as total_items,
  SUM(CASE WHEN need_to_purchase THEN 1 ELSE 0 END) as items_to_purchase
FROM inventory_items
WHERE year = EXTRACT(YEAR FROM CURRENT_DATE)
GROUP BY category
ORDER BY category;

-- RLS Policies
ALTER TABLE inventory_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_transactions ENABLE ROW LEVEL SECURITY;

-- Admins can manage inventory
CREATE POLICY "Admins can manage inventory"
  ON inventory_items
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  );

-- Admins can manage inventory transactions
CREATE POLICY "Admins can manage inventory transactions"
  ON inventory_transactions
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  );

-- Members can view inventory (read-only)
CREATE POLICY "Members can view inventory"
  ON inventory_items
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('member', 'admin')
    )
  );

-- Trigger to auto-create transaction on quantity change
CREATE OR REPLACE FUNCTION log_inventory_change()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.quantity_on_hand IS DISTINCT FROM NEW.quantity_on_hand THEN
    INSERT INTO inventory_transactions (
      item_id,
      transaction_type,
      quantity,
      previous_quantity,
      new_quantity,
      performed_by
    ) VALUES (
      NEW.id,
      CASE
        WHEN NEW.quantity_on_hand > OLD.quantity_on_hand THEN 'check_in'
        ELSE 'check_out'
      END,
      ABS(NEW.quantity_on_hand - OLD.quantity_on_hand),
      OLD.quantity_on_hand,
      NEW.quantity_on_hand,
      auth.uid()
    );
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER inventory_change_trigger
  AFTER UPDATE OF quantity_on_hand ON inventory_items
  FOR EACH ROW
  EXECUTE FUNCTION log_inventory_change();

-- Indexes
CREATE INDEX IF NOT EXISTS idx_inventory_items_category ON inventory_items(category);
CREATE INDEX IF NOT EXISTS idx_inventory_items_location ON inventory_items(location);
CREATE INDEX IF NOT EXISTS idx_inventory_items_year ON inventory_items(year);
CREATE INDEX IF NOT EXISTS idx_inventory_items_need_purchase ON inventory_items(need_to_purchase) WHERE need_to_purchase = TRUE;
CREATE INDEX IF NOT EXISTS idx_inventory_transactions_item ON inventory_transactions(item_id);
