-- Migration: Add payment line items tracking
-- Tracks individual line items from Givebutter transactions (Base Dues, RV Dues, etc.)

-- ============================================
-- PAYMENT LINE ITEMS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS payment_line_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  user_id UUID REFERENCES profiles(id) ON DELETE SET NULL,

  -- Line item details from Givebutter
  description TEXT NOT NULL,
  item_type TEXT, -- 'ticket', 'donation', etc.
  price DECIMAL(10,2) NOT NULL, -- Original price before discount
  discount DECIMAL(10,2) DEFAULT 0, -- Discount amount
  total DECIMAL(10,2) NOT NULL, -- Final amount (price - discount)
  quantity INT DEFAULT 1,

  -- Categorization for reporting
  category TEXT CHECK (category IN ('base_dues', 'rv_dues', 'donation', 'other')),

  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes
CREATE INDEX idx_payment_line_items_payment ON payment_line_items(payment_id);
CREATE INDEX idx_payment_line_items_user ON payment_line_items(user_id);
CREATE INDEX idx_payment_line_items_category ON payment_line_items(category);

-- ============================================
-- UPDATE FEE TIERS
-- RV dues are now ADD-ONS, not replacements
-- ============================================

-- Update existing RV tiers to be add-on amounts
UPDATE fee_tiers SET
  amount = 1500.00,
  display_name = 'RV Add-on (30 Amp)'
WHERE name = 'rv_30amp' AND year = 2026;

UPDATE fee_tiers SET
  amount = 2000.00,
  display_name = 'RV Add-on (50 Amp)'
WHERE name = 'rv_50amp' AND year = 2026;

-- ============================================
-- MULTIPLE FEE ASSIGNMENTS
-- Users can now have multiple fee assignments (base + rv add-on)
-- ============================================

-- Remove unique constraint on fee_assignments if it exists
-- (Allow multiple fee assignments per user per year)
ALTER TABLE fee_assignments
DROP CONSTRAINT IF EXISTS fee_assignments_user_id_year_key;

-- Add fee type column to distinguish base vs add-on fees
ALTER TABLE fee_assignments
ADD COLUMN IF NOT EXISTS fee_type TEXT DEFAULT 'base'
CHECK (fee_type IN ('base', 'addon'));

-- Add unique constraint: one fee per type per user per year
ALTER TABLE fee_assignments
ADD CONSTRAINT fee_assignments_user_type_year_unique
UNIQUE (user_id, fee_type, year);

-- ============================================
-- UPDATE PAYMENT FUNCTIONS
-- Sum all fee assignments (base + addons)
-- ============================================

CREATE OR REPLACE FUNCTION get_amount_owed(p_user_id UUID, p_year INT)
RETURNS NUMERIC AS $$
DECLARE
  v_total_fees NUMERIC := 0;
  v_total_discount NUMERIC := 0;
  v_discount RECORD;
  v_fee RECORD;
BEGIN
  -- Sum ALL fee assignments for this user/year (base + addons)
  FOR v_fee IN
    SELECT ft.amount
    FROM fee_assignments fa
    JOIN fee_tiers ft ON ft.id = fa.fee_tier_id
    WHERE fa.user_id = p_user_id AND fa.year = p_year
  LOOP
    v_total_fees := v_total_fees + v_fee.amount;
  END LOOP;

  IF v_total_fees = 0 THEN
    RETURN NULL;
  END IF;

  -- Calculate total discounts
  FOR v_discount IN
    SELECT dc.discount_type, dc.discount_value
    FROM discounts_applied da
    JOIN discount_codes dc ON dc.id = da.discount_code_id
    WHERE da.user_id = p_user_id AND da.year = p_year
  LOOP
    CASE v_discount.discount_type
      WHEN 'fixed' THEN
        v_total_discount := v_total_discount + v_discount.discount_value;
      WHEN 'percent' THEN
        v_total_discount := v_total_discount + (v_total_fees * v_discount.discount_value / 100);
      WHEN 'set_price' THEN
        -- set_price overrides the fee entirely
        RETURN v_discount.discount_value;
    END CASE;
  END LOOP;

  RETURN GREATEST(v_total_fees - v_total_discount, 0);
END;
$$ LANGUAGE plpgsql STABLE;

-- ============================================
-- HELPER FUNCTION TO CATEGORIZE LINE ITEMS
-- ============================================

CREATE OR REPLACE FUNCTION categorize_line_item(description TEXT)
RETURNS TEXT AS $$
BEGIN
  IF description ILIKE '%base%dues%' OR description ILIKE '%membership%' THEN
    RETURN 'base_dues';
  ELSIF description ILIKE '%rv%' OR description ILIKE '%amp%' THEN
    RETURN 'rv_dues';
  ELSIF description ILIKE '%donat%' OR description ILIKE '%gift%' THEN
    RETURN 'donation';
  ELSE
    RETURN 'other';
  END IF;
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- ============================================
-- VIEW FOR PAYMENT BREAKDOWN
-- ============================================

CREATE OR REPLACE VIEW user_payment_breakdown AS
SELECT
  p.id AS user_id,
  p.name,
  p.email,
  EXTRACT(YEAR FROM NOW())::INT AS year,
  -- Base dues
  (SELECT COALESCE(SUM(ft.amount), 0)
   FROM fee_assignments fa
   JOIN fee_tiers ft ON ft.id = fa.fee_tier_id
   WHERE fa.user_id = p.id AND fa.year = EXTRACT(YEAR FROM NOW())::INT AND fa.fee_type = 'base') AS base_dues_owed,
  -- RV/addon dues
  (SELECT COALESCE(SUM(ft.amount), 0)
   FROM fee_assignments fa
   JOIN fee_tiers ft ON ft.id = fa.fee_tier_id
   WHERE fa.user_id = p.id AND fa.year = EXTRACT(YEAR FROM NOW())::INT AND fa.fee_type = 'addon') AS addon_dues_owed,
  -- Paid amounts by category
  (SELECT COALESCE(SUM(pli.total), 0)
   FROM payment_line_items pli
   JOIN payments pay ON pay.id = pli.payment_id
   WHERE pli.user_id = p.id AND pli.category = 'base_dues'
   AND pay.payment_status = 'succeeded'
   AND EXTRACT(YEAR FROM pay.payment_date) = EXTRACT(YEAR FROM NOW())::INT) AS base_dues_paid,
  (SELECT COALESCE(SUM(pli.total), 0)
   FROM payment_line_items pli
   JOIN payments pay ON pay.id = pli.payment_id
   WHERE pli.user_id = p.id AND pli.category = 'rv_dues'
   AND pay.payment_status = 'succeeded'
   AND EXTRACT(YEAR FROM pay.payment_date) = EXTRACT(YEAR FROM NOW())::INT) AS rv_dues_paid
FROM profiles p;

COMMENT ON TABLE payment_line_items IS 'Individual line items from Givebutter transactions';
