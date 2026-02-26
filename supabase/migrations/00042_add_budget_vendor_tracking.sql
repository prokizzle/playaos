-- Migration: Add Budget and Vendor Tracking
-- Phase 2: Replaces "Vendor Payments" and "Budget" tabs from legacy Ops spreadsheet

-- Service types for vendors
CREATE TYPE vendor_service_type AS ENUM (
  'power',
  'water',
  'sanitation',
  'waste',
  'rental',
  'food',
  'supplies',
  'entertainment',
  'other'
);

-- Payment status for vendor payments
CREATE TYPE payment_status AS ENUM (
  'pending',
  'paid',
  'overdue',
  'cancelled'
);

-- Vendors table
CREATE TABLE IF NOT EXISTS vendors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  contact_name TEXT,
  contact_email TEXT,
  contact_phone TEXT,
  service_type vendor_service_type NOT NULL DEFAULT 'other',
  contract_url TEXT,
  notes TEXT,
  year INTEGER NOT NULL DEFAULT EXTRACT(YEAR FROM CURRENT_DATE),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Vendor payments table
CREATE TABLE IF NOT EXISTS vendor_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id UUID NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  amount DECIMAL(10, 2) NOT NULL,
  description TEXT,
  due_date DATE,
  paid_date DATE,
  status payment_status NOT NULL DEFAULT 'pending',
  invoice_url TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Budget categories
CREATE TYPE budget_category AS ENUM (
  'infrastructure',
  'kitchen',
  'entertainment',
  'sanitation',
  'power',
  'water',
  'supplies',
  'transportation',
  'contingency',
  'other'
);

-- Budget line items table
CREATE TABLE IF NOT EXISTS budget_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category budget_category NOT NULL DEFAULT 'other',
  description TEXT NOT NULL,
  estimated_amount DECIMAL(10, 2) NOT NULL DEFAULT 0,
  actual_amount DECIMAL(10, 2),
  vendor_id UUID REFERENCES vendors(id) ON DELETE SET NULL,
  notes TEXT,
  year INTEGER NOT NULL DEFAULT EXTRACT(YEAR FROM CURRENT_DATE),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- View for budget summary by category
CREATE OR REPLACE VIEW budget_summary AS
SELECT
  year,
  category,
  SUM(estimated_amount) as total_estimated,
  SUM(COALESCE(actual_amount, 0)) as total_actual,
  SUM(estimated_amount) - SUM(COALESCE(actual_amount, 0)) as variance
FROM budget_items
GROUP BY year, category
ORDER BY year DESC, category;

-- View for overall budget totals
CREATE OR REPLACE VIEW budget_totals AS
SELECT
  year,
  SUM(estimated_amount) as total_budget,
  SUM(COALESCE(actual_amount, 0)) as total_spent,
  SUM(estimated_amount) - SUM(COALESCE(actual_amount, 0)) as remaining
FROM budget_items
GROUP BY year
ORDER BY year DESC;

-- View for vendor payment status summary
CREATE OR REPLACE VIEW vendor_payment_summary AS
SELECT
  v.id as vendor_id,
  v.name as vendor_name,
  v.service_type,
  v.year,
  COUNT(vp.id) as total_payments,
  SUM(CASE WHEN vp.status = 'paid' THEN 1 ELSE 0 END) as paid_count,
  SUM(CASE WHEN vp.status = 'pending' THEN 1 ELSE 0 END) as pending_count,
  SUM(CASE WHEN vp.status = 'overdue' THEN 1 ELSE 0 END) as overdue_count,
  SUM(vp.amount) as total_amount,
  SUM(CASE WHEN vp.status = 'paid' THEN vp.amount ELSE 0 END) as paid_amount,
  SUM(CASE WHEN vp.status IN ('pending', 'overdue') THEN vp.amount ELSE 0 END) as outstanding_amount
FROM vendors v
LEFT JOIN vendor_payments vp ON vp.vendor_id = v.id
GROUP BY v.id, v.name, v.service_type, v.year;

-- RLS Policies
ALTER TABLE vendors ENABLE ROW LEVEL SECURITY;
ALTER TABLE vendor_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE budget_items ENABLE ROW LEVEL SECURITY;

-- Admins can manage vendors
CREATE POLICY "Admins can manage vendors"
  ON vendors
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  );

-- Admins can manage vendor payments
CREATE POLICY "Admins can manage vendor payments"
  ON vendor_payments
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  );

-- Admins can manage budget items
CREATE POLICY "Admins can manage budget items"
  ON budget_items
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  );

-- Indexes for efficient queries
CREATE INDEX IF NOT EXISTS idx_vendors_year ON vendors(year);
CREATE INDEX IF NOT EXISTS idx_vendors_service_type ON vendors(service_type);
CREATE INDEX IF NOT EXISTS idx_vendor_payments_vendor_id ON vendor_payments(vendor_id);
CREATE INDEX IF NOT EXISTS idx_vendor_payments_status ON vendor_payments(status);
CREATE INDEX IF NOT EXISTS idx_vendor_payments_due_date ON vendor_payments(due_date);
CREATE INDEX IF NOT EXISTS idx_budget_items_year ON budget_items(year);
CREATE INDEX IF NOT EXISTS idx_budget_items_category ON budget_items(category);

-- Trigger to auto-update payment status to overdue
CREATE OR REPLACE FUNCTION update_overdue_payments()
RETURNS TRIGGER AS $$
BEGIN
  -- Mark pending payments as overdue if due date has passed
  UPDATE vendor_payments
  SET status = 'overdue', updated_at = NOW()
  WHERE status = 'pending'
    AND due_date < CURRENT_DATE;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

-- Run overdue check daily via cron or on vendor_payments changes
CREATE TRIGGER check_overdue_on_insert
  AFTER INSERT ON vendor_payments
  FOR EACH STATEMENT
  EXECUTE FUNCTION update_overdue_payments();
