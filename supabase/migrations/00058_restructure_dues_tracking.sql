-- Migration: Restructure Dues Tracking
-- Separates concepts:
-- 1. Payments (transaction.succeeded) - who paid, how much
-- 2. Dues (ticket.created) - camp membership dues by category
-- 3. Tickets (existing) - Burning Man event tickets (separate system)

-- ============================================
-- CREATE DUES TYPE ENUM
-- ============================================
DO $$ BEGIN
  CREATE TYPE dues_type AS ENUM ('base_dues', 'rv_30amp', 'rv_50amp', 'donation', 'other');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- ============================================
-- RENAME payment_line_items TO dues_payments
-- More descriptive name for camp dues tracking
-- ============================================

-- First, rename the table
ALTER TABLE IF EXISTS payment_line_items RENAME TO dues_payments;

-- Rename indexes
ALTER INDEX IF EXISTS idx_payment_line_items_payment RENAME TO idx_dues_payments_payment;
ALTER INDEX IF EXISTS idx_payment_line_items_user RENAME TO idx_dues_payments_user;
ALTER INDEX IF EXISTS idx_payment_line_items_category RENAME TO idx_dues_payments_category;

-- ============================================
-- ADD DUES-SPECIFIC FIELDS
-- ============================================

-- Add givebutter_ticket_id for deduplication
ALTER TABLE dues_payments
ADD COLUMN IF NOT EXISTS givebutter_ticket_id TEXT UNIQUE;

-- Add dues_type column (more specific than category)
ALTER TABLE dues_payments
ADD COLUMN IF NOT EXISTS dues_type dues_type;

-- Migrate existing category data to dues_type
UPDATE dues_payments SET dues_type =
  CASE
    WHEN category = 'base_dues' THEN 'base_dues'::dues_type
    WHEN category = 'rv_dues' AND (description ILIKE '%30%' OR description ILIKE '%30amp%') THEN 'rv_30amp'::dues_type
    WHEN category = 'rv_dues' AND (description ILIKE '%50%' OR description ILIKE '%50amp%') THEN 'rv_50amp'::dues_type
    WHEN category = 'rv_dues' THEN 'rv_30amp'::dues_type -- Default RV to 30amp
    WHEN category = 'donation' THEN 'donation'::dues_type
    ELSE 'other'::dues_type
  END
WHERE dues_type IS NULL;

-- Add year column for easier querying
ALTER TABLE dues_payments
ADD COLUMN IF NOT EXISTS year INT DEFAULT EXTRACT(YEAR FROM CURRENT_DATE);

-- ============================================
-- UPDATE VIEWS FOR DUES TRACKING
-- ============================================

-- Drop and recreate user_payment_breakdown with better dues tracking
DROP VIEW IF EXISTS user_payment_breakdown;
CREATE OR REPLACE VIEW user_payment_breakdown AS
SELECT
  p.id AS user_id,
  p.name,
  p.email,
  EXTRACT(YEAR FROM NOW())::INT AS year,
  -- Base dues owed (from fee_assignments)
  COALESCE((
    SELECT SUM(ft.amount)
    FROM fee_assignments fa
    JOIN fee_tiers ft ON ft.id = fa.fee_tier_id
    WHERE fa.user_id = p.id
      AND fa.year = EXTRACT(YEAR FROM NOW())::INT
      AND fa.fee_type = 'base'
  ), 0) AS base_dues_owed,
  -- RV addon dues owed
  COALESCE((
    SELECT SUM(ft.amount)
    FROM fee_assignments fa
    JOIN fee_tiers ft ON ft.id = fa.fee_tier_id
    WHERE fa.user_id = p.id
      AND fa.year = EXTRACT(YEAR FROM NOW())::INT
      AND fa.fee_type = 'addon'
  ), 0) AS addon_dues_owed,
  -- Base dues paid (from dues_payments)
  COALESCE((
    SELECT SUM(dp.total)
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND dp.dues_type = 'base_dues'
      AND pay.payment_status = 'succeeded'
      AND dp.year = EXTRACT(YEAR FROM NOW())::INT
  ), 0) AS base_dues_paid,
  -- RV dues paid (30amp + 50amp)
  COALESCE((
    SELECT SUM(dp.total)
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND dp.dues_type IN ('rv_30amp', 'rv_50amp')
      AND pay.payment_status = 'succeeded'
      AND dp.year = EXTRACT(YEAR FROM NOW())::INT
  ), 0) AS rv_dues_paid,
  -- Donations
  COALESCE((
    SELECT SUM(dp.total)
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND dp.dues_type = 'donation'
      AND pay.payment_status = 'succeeded'
      AND dp.year = EXTRACT(YEAR FROM NOW())::INT
  ), 0) AS donations_paid
FROM profiles p;

-- ============================================
-- VIEW: DUES SUMMARY BY TYPE
-- For admin dashboard
-- ============================================
CREATE OR REPLACE VIEW dues_summary AS
SELECT
  dp.year,
  dp.dues_type,
  COUNT(DISTINCT dp.user_id) AS member_count,
  SUM(dp.total) AS total_collected,
  COUNT(*) AS payment_count
FROM dues_payments dp
JOIN payments pay ON pay.id = dp.payment_id
WHERE pay.payment_status = 'succeeded'
GROUP BY dp.year, dp.dues_type
ORDER BY dp.year DESC, dp.dues_type;

-- ============================================
-- VIEW: MEMBER DUES STATUS
-- Shows each member's dues status with breakdown
-- ============================================
CREATE OR REPLACE VIEW member_dues_status AS
SELECT
  p.id AS user_id,
  p.name,
  p.email,
  p.status AS member_status,
  EXTRACT(YEAR FROM NOW())::INT AS year,
  -- Has paid base dues?
  EXISTS (
    SELECT 1 FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND dp.dues_type = 'base_dues'
      AND pay.payment_status = 'succeeded'
      AND dp.year = EXTRACT(YEAR FROM NOW())::INT
  ) AS has_paid_base_dues,
  -- Has paid RV dues?
  EXISTS (
    SELECT 1 FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND dp.dues_type IN ('rv_30amp', 'rv_50amp')
      AND pay.payment_status = 'succeeded'
      AND dp.year = EXTRACT(YEAR FROM NOW())::INT
  ) AS has_paid_rv_dues,
  -- RV type if paid
  (
    SELECT dp.dues_type::TEXT
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND dp.dues_type IN ('rv_30amp', 'rv_50amp')
      AND pay.payment_status = 'succeeded'
      AND dp.year = EXTRACT(YEAR FROM NOW())::INT
    LIMIT 1
  ) AS rv_type,
  -- Total paid this year
  COALESCE((
    SELECT SUM(dp.total)
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND pay.payment_status = 'succeeded'
      AND dp.year = EXTRACT(YEAR FROM NOW())::INT
  ), 0) AS total_paid
FROM profiles p
WHERE p.status IN ('approved', 'active')
ORDER BY p.name;

-- ============================================
-- RLS POLICIES FOR DUES_PAYMENTS
-- ============================================
ALTER TABLE dues_payments ENABLE ROW LEVEL SECURITY;

-- Admins can manage all dues
CREATE POLICY "Admins can manage dues" ON dues_payments
FOR ALL TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM profiles
    WHERE profiles.id = auth.uid()
    AND (profiles.role IN ('admin', 'super_admin') OR 'finance' = ANY(profiles.admin_roles))
  )
);

-- Members can view their own dues
CREATE POLICY "Members can view own dues" ON dues_payments
FOR SELECT TO authenticated
USING (user_id = auth.uid());

-- Service role can do everything (for webhooks)
CREATE POLICY "Service role full access" ON dues_payments
FOR ALL TO service_role
USING (true)
WITH CHECK (true);

COMMENT ON TABLE dues_payments IS 'Camp membership dues payments from Givebutter ticket.created events';
COMMENT ON VIEW member_dues_status IS 'Summary of each member''s dues payment status';
COMMENT ON VIEW dues_summary IS 'Aggregate dues collection by type and year';
