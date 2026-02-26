-- Migration: Add vendor type and outreach columns
-- Distinguishes contractors from on-playa vendors, adds contact fields

ALTER TABLE vendors ADD COLUMN vendor_type TEXT DEFAULT 'contractor'
  CHECK (vendor_type IN ('contractor', 'on_playa'));

ALTER TABLE vendors ADD COLUMN on_playa_address TEXT;

ALTER TABLE vendors ADD COLUMN website TEXT;

-- Recreate vendor_payment_summary view with new columns
-- Must DROP first because CREATE OR REPLACE can't reorder columns
DROP VIEW IF EXISTS vendor_payment_summary;
CREATE VIEW vendor_payment_summary AS
SELECT
  v.id as vendor_id,
  v.name as vendor_name,
  v.service_type,
  v.vendor_type,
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
GROUP BY v.id, v.name, v.service_type, v.vendor_type, v.year;
