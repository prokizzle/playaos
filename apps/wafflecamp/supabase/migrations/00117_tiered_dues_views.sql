-- Split donations out of total_paid in member_dues_status view
--   total_paid now only includes dues (all tiers + RV add-ons)
--   total_donations is a new column for donation amounts
--   has_paid_base_dues recognizes all four dues tiers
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
      AND dp.dues_type IN ('base_dues', 'standard_dues', 'supporter_dues', 'patron_dues')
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
  -- Dues only (all tiers + RV, excludes donations)
  COALESCE((
    SELECT SUM(dp.total)
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND pay.payment_status = 'succeeded'
      AND dp.year = EXTRACT(YEAR FROM NOW())::INT
      AND dp.dues_type IN ('base_dues', 'standard_dues', 'supporter_dues', 'patron_dues', 'rv_30amp', 'rv_50amp')
  ), 0) AS total_paid,
  -- Donations only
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

-- Recreate dues_summary to show every fee tier (even with $0 collected)
--   plus donation/other rows from actual payments
DROP VIEW IF EXISTS dues_summary;
CREATE VIEW dues_summary AS
-- Fee tiers: always show every active tier for the year
SELECT
  ft.year,
  CASE ft.name
    WHEN 'base' THEN 'base_dues'
    WHEN 'standard' THEN 'standard_dues'
    WHEN 'supporter' THEN 'supporter_dues'
    WHEN 'patron' THEN 'patron_dues'
    ELSE ft.name
  END AS dues_type,
  ft.display_name,
  ft.amount AS tier_price,
  COUNT(DISTINCT dp.user_id) AS member_count,
  COALESCE(SUM(dp.total), 0) AS total_collected,
  COUNT(dp.id) AS payment_count
FROM fee_tiers ft
LEFT JOIN dues_payments dp
  ON dp.dues_type::TEXT = CASE ft.name
    WHEN 'base' THEN 'base_dues'
    WHEN 'standard' THEN 'standard_dues'
    WHEN 'supporter' THEN 'supporter_dues'
    WHEN 'patron' THEN 'patron_dues'
    ELSE ft.name
  END
  AND dp.year = ft.year
LEFT JOIN payments pay
  ON pay.id = dp.payment_id
  AND pay.payment_status = 'succeeded'
WHERE ft.is_active = true
GROUP BY ft.year, ft.name, ft.display_name, ft.amount

UNION ALL

-- Donations: only if any exist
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

-- Other: only if any exist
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
