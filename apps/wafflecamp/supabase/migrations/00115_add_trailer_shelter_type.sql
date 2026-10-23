-- Add "trailer" as a distinct shelter type
-- Trailers (travel trailers, toy haulers) are charged RV fees like motorhomes

-- 1. Update the shelter_type check constraint to include 'trailer'
ALTER TABLE shelters DROP CONSTRAINT IF EXISTS shelters_shelter_type_check;
ALTER TABLE shelters ADD CONSTRAINT shelters_shelter_type_check
  CHECK (shelter_type IN ('rv', 'shiftpod', 'tent', 'hexayurt', 'other', 'car', 'truck', 'van', 'trailer'));

-- 2. Recreate member_dues_status view to recognize trailers as RV-fee-owing
CREATE OR REPLACE VIEW member_dues_status AS
SELECT
  p.id AS user_id,
  p.name,
  p.email,
  p.status AS member_status,
  EXTRACT(YEAR FROM NOW())::INT AS year,
  EXISTS (
    SELECT 1 FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND dp.dues_type = 'base_dues'
      AND pay.payment_status = 'succeeded'
      AND dp.year = EXTRACT(YEAR FROM NOW())::INT
  ) AS has_paid_base_dues,
  EXISTS (
    SELECT 1 FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND dp.dues_type IN ('rv_30amp', 'rv_50amp')
      AND pay.payment_status = 'succeeded'
      AND dp.year = EXTRACT(YEAR FROM NOW())::INT
  ) AS has_paid_rv_dues,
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
  COALESCE((
    SELECT SUM(dp.total)
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND pay.payment_status = 'succeeded'
      AND dp.year = EXTRACT(YEAR FROM NOW())::INT
  ), 0) AS total_paid,
  -- KEY CHANGE: shelter_type IN ('rv', 'trailer') instead of just 'rv'
  EXISTS (
    SELECT 1 FROM shelters s
    WHERE s.owner_user_id = p.id
      AND s.shelter_type IN ('rv', 'trailer')
      AND s.year = EXTRACT(YEAR FROM NOW())::INT
  ) AS owns_rv_shelter,
  (
    SELECT s.rv_amperage
    FROM shelters s
    WHERE s.owner_user_id = p.id
      AND s.shelter_type IN ('rv', 'trailer')
      AND s.year = EXTRACT(YEAR FROM NOW())::INT
    LIMIT 1
  ) AS rv_amperage
FROM profiles p
WHERE p.status IN ('approved', 'active')
   OR p.role IN ('admin', 'super_admin')
ORDER BY p.name;
