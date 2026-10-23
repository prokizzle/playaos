-- Add shelter ownership columns to member_dues_status view
-- Previously, the view only tracked who PAID RV dues, not who OWES them.
-- Now we can compare owns_rv_shelter (from shelters table) with has_paid_rv_dues
-- to identify members who owe but haven't paid.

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
  ), 0) AS total_paid,
  -- Owns an RV shelter this year? (determines if RV dues are owed)
  EXISTS (
    SELECT 1 FROM shelters s
    WHERE s.owner_user_id = p.id
      AND s.shelter_type = 'rv'
      AND s.year = EXTRACT(YEAR FROM NOW())::INT
  ) AS owns_rv_shelter,
  -- RV amperage from owned shelter (for display and widget resolution)
  (
    SELECT s.rv_amperage
    FROM shelters s
    WHERE s.owner_user_id = p.id
      AND s.shelter_type = 'rv'
      AND s.year = EXTRACT(YEAR FROM NOW())::INT
    LIMIT 1
  ) AS rv_amperage
FROM profiles p
WHERE p.status IN ('approved', 'active')
   OR p.role IN ('admin', 'super_admin')
ORDER BY p.name;

COMMENT ON VIEW member_dues_status IS 'Summary of each member''s dues payment status including RV shelter ownership. Includes approved/active members and all admins.';
