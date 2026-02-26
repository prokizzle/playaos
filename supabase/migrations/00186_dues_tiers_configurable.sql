-- Dues tier names and count configurable via fee_tiers (1 or more tiers).
-- - profiles.selected_dues_tier: allow any tier slug (drop hardcoded CHECK)
-- - dues_payments: add fee_tier_id so tier payments reference fee_tiers; add 'tier_dues' enum
-- - Views: member_dues_status and dues_summary use fee_tier_id and all fee_tiers rows
-- - fee_tiers: add optional guideline and description for pay-dues UI

-- 1. Add optional copy for pay-dues tier selector
ALTER TABLE fee_tiers
  ADD COLUMN IF NOT EXISTS guideline TEXT,
  ADD COLUMN IF NOT EXISTS description TEXT;

COMMENT ON COLUMN fee_tiers.guideline IS 'Short guideline for tier (e.g. "If you fly economy")';
COMMENT ON COLUMN fee_tiers.description IS 'Longer description for pay-dues tier card';

-- 2. Allow any tier slug in profiles (validated by app against fee_tiers)
ALTER TABLE profiles
  DROP CONSTRAINT IF EXISTS profiles_selected_dues_tier_check;

COMMENT ON COLUMN profiles.selected_dues_tier IS 'Dues tier slug from fee_tiers (e.g. base, standard). Valid for current year.';

-- 3. Add tier_dues to enum and fee_tier_id to dues_payments
ALTER TYPE dues_type ADD VALUE IF NOT EXISTS 'tier_dues';

ALTER TABLE dues_payments
  ADD COLUMN IF NOT EXISTS fee_tier_id UUID REFERENCES fee_tiers(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_dues_payments_fee_tier ON dues_payments(fee_tier_id);

COMMENT ON COLUMN dues_payments.fee_tier_id IS 'When set, this row is tier dues for that fee_tier (dues_type = tier_dues). Legacy rows use dues_type base_dues etc.';

-- 4. Backfill fee_tier_id for existing tier payments
UPDATE dues_payments dp
SET fee_tier_id = ft.id
FROM fee_tiers ft
WHERE ft.year = dp.year
  AND ft.name || '_dues' = dp.dues_type::text
  AND dp.fee_tier_id IS NULL
  AND dp.dues_type IN ('base_dues', 'standard_dues', 'supporter_dues', 'patron_dues');

-- 5. member_dues_status: has_paid_base_dues = paid any dues tier (by fee_tier_id or legacy enum)
DROP VIEW IF EXISTS member_dues_status;
CREATE VIEW member_dues_status AS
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
      AND pay.payment_status = 'succeeded'
      AND dp.year = EXTRACT(YEAR FROM NOW())::INT
      AND (
        dp.fee_tier_id IS NOT NULL
        OR dp.dues_type IN ('base_dues', 'standard_dues', 'supporter_dues', 'patron_dues')
      )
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
      AND (
        dp.fee_tier_id IS NOT NULL
        OR dp.dues_type IN ('base_dues', 'standard_dues', 'supporter_dues', 'patron_dues', 'rv_30amp', 'rv_50amp')
      )
  ), 0) AS total_paid,
  COALESCE((
    SELECT SUM(dp.total)
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND pay.payment_status = 'succeeded'
      AND dp.year = EXTRACT(YEAR FROM NOW())::INT
      AND dp.dues_type = 'donation'
  ), 0) AS total_donations,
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

-- 6. dues_summary: one row per fee_tier (join by fee_tier_id or legacy dues_type); only succeeded payments
DROP VIEW IF EXISTS dues_summary;
CREATE VIEW dues_summary AS
SELECT
  ft.year,
  ft.name || '_dues' AS dues_type,
  ft.display_name,
  ft.amount AS tier_price,
  COUNT(DISTINCT CASE WHEN pay.id IS NOT NULL THEN dp.user_id END) AS member_count,
  COALESCE(SUM(CASE WHEN pay.id IS NOT NULL THEN dp.total END), 0) AS total_collected,
  COUNT(CASE WHEN pay.id IS NOT NULL THEN 1 END) AS payment_count
FROM fee_tiers ft
LEFT JOIN dues_payments dp
  ON (dp.fee_tier_id = ft.id OR (dp.fee_tier_id IS NULL AND dp.dues_type::text = ft.name || '_dues'))
  AND dp.year = ft.year
LEFT JOIN payments pay
  ON pay.id = dp.payment_id
  AND pay.payment_status = 'succeeded'
WHERE ft.is_active = true
  AND ft.name NOT IN ('rv_30amp', 'rv_50amp')
GROUP BY ft.year, ft.name, ft.display_name, ft.amount

UNION ALL

SELECT
  ft.year,
  ft.name AS dues_type,
  ft.display_name,
  ft.amount AS tier_price,
  COUNT(DISTINCT CASE WHEN pay.id IS NOT NULL THEN dp.user_id END) AS member_count,
  COALESCE(SUM(CASE WHEN pay.id IS NOT NULL THEN dp.total END), 0) AS total_collected,
  COUNT(CASE WHEN pay.id IS NOT NULL THEN 1 END) AS payment_count
FROM fee_tiers ft
LEFT JOIN dues_payments dp
  ON dp.dues_type::text = ft.name
  AND dp.year = ft.year
LEFT JOIN payments pay
  ON pay.id = dp.payment_id
  AND pay.payment_status = 'succeeded'
WHERE ft.is_active = true
  AND ft.name IN ('rv_30amp', 'rv_50amp')
GROUP BY ft.year, ft.name, ft.display_name, ft.amount

UNION ALL

SELECT
  dp.year,
  dp.dues_type::TEXT AS dues_type,
  'Donations' AS display_name,
  NULL AS tier_price,
  COUNT(DISTINCT dp.user_id) AS member_count,
  COALESCE(SUM(dp.total), 0) AS total_collected,
  COUNT(dp.id) AS payment_count
FROM dues_payments dp
JOIN payments pay ON pay.id = dp.payment_id AND pay.payment_status = 'succeeded'
WHERE dp.dues_type = 'donation'
GROUP BY dp.year, dp.dues_type

UNION ALL

SELECT
  dp.year,
  dp.dues_type::TEXT AS dues_type,
  'Other' AS display_name,
  NULL AS tier_price,
  COUNT(DISTINCT dp.user_id) AS member_count,
  COALESCE(SUM(dp.total), 0) AS total_collected,
  COUNT(dp.id) AS payment_count
FROM dues_payments dp
JOIN payments pay ON pay.id = dp.payment_id AND pay.payment_status = 'succeeded'
WHERE dp.dues_type = 'other'
GROUP BY dp.year, dp.dues_type

ORDER BY year DESC, dues_type;
