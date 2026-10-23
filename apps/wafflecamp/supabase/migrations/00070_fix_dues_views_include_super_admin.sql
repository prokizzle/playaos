-- Fix member_dues_status view to include super_admins regardless of status
-- Previously filtered only by status IN ('approved', 'active'), which excluded
-- super_admin users who hadn't been explicitly activated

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
   OR p.role IN ('admin', 'super_admin')
ORDER BY p.name;

COMMENT ON VIEW member_dues_status IS 'Summary of each member''s dues payment status. Includes approved/active members and all admins.';
