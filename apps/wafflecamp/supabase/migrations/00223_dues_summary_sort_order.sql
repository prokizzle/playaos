-- Sort dues_summary: base tiers first, then RV, then donations, then other
DROP VIEW IF EXISTS dues_summary CASCADE;

CREATE VIEW dues_summary AS
-- Fee tiers from fee_tiers table (base dues + RV add-ons)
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
  COUNT(DISTINCT CASE WHEN pay.id IS NOT NULL THEN dp.user_id END) AS member_count,
  COALESCE(SUM(CASE WHEN pay.id IS NOT NULL THEN dp.total ELSE 0 END), 0) AS total_collected,
  COUNT(CASE WHEN pay.id IS NOT NULL THEN dp.id END) AS payment_count,
  CASE ft.name
    WHEN 'base' THEN 1
    WHEN 'standard' THEN 2
    WHEN 'supporter' THEN 3
    WHEN 'patron' THEN 4
    WHEN 'rv_30amp' THEN 10
    WHEN 'rv_50amp' THEN 11
    ELSE 20
  END AS sort_order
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

-- Base dues types not in fee_tiers (succeeded payments only)
SELECT
  dp.year,
  dp.dues_type::TEXT AS dues_type,
  CASE dp.dues_type::TEXT
    WHEN 'base_dues' THEN 'Base Dues'
    WHEN 'standard_dues' THEN 'Standard Dues'
    WHEN 'supporter_dues' THEN 'Supporter Dues'
    WHEN 'patron_dues' THEN 'Patron Dues'
    ELSE initcap(replace(dp.dues_type::TEXT, '_', ' '))
  END AS display_name,
  NULL::numeric AS tier_price,
  COUNT(DISTINCT dp.user_id) AS member_count,
  COALESCE(SUM(dp.total), 0) AS total_collected,
  COUNT(dp.id) AS payment_count,
  CASE dp.dues_type::TEXT
    WHEN 'base_dues' THEN 1
    WHEN 'standard_dues' THEN 2
    WHEN 'supporter_dues' THEN 3
    WHEN 'patron_dues' THEN 4
    ELSE 20
  END AS sort_order
FROM dues_payments dp
JOIN payments pay ON pay.id = dp.payment_id AND pay.payment_status = 'succeeded'
WHERE dp.dues_type IN ('base_dues', 'standard_dues', 'supporter_dues', 'patron_dues')
  AND NOT EXISTS (
    SELECT 1 FROM fee_tiers ft
    WHERE ft.year = dp.year
    AND ft.is_active = true
    AND CASE ft.name
      WHEN 'base' THEN 'base_dues'
      WHEN 'standard' THEN 'standard_dues'
      WHEN 'supporter' THEN 'supporter_dues'
      WHEN 'patron' THEN 'patron_dues'
      ELSE ft.name
    END = dp.dues_type::TEXT
  )
GROUP BY dp.year, dp.dues_type

UNION ALL

-- Donations (succeeded only)
SELECT
  dp.year,
  dp.dues_type::TEXT AS dues_type,
  'Donations' AS display_name,
  NULL AS tier_price,
  COUNT(DISTINCT dp.user_id) AS member_count,
  COALESCE(SUM(dp.total), 0) AS total_collected,
  COUNT(dp.id) AS payment_count,
  30 AS sort_order
FROM dues_payments dp
JOIN payments pay ON pay.id = dp.payment_id AND pay.payment_status = 'succeeded'
WHERE dp.dues_type = 'donation'
GROUP BY dp.year, dp.dues_type

UNION ALL

-- Other (succeeded only)
SELECT
  dp.year,
  dp.dues_type::TEXT AS dues_type,
  'Other' AS display_name,
  NULL AS tier_price,
  COUNT(DISTINCT dp.user_id) AS member_count,
  COALESCE(SUM(dp.total), 0) AS total_collected,
  COUNT(dp.id) AS payment_count,
  40 AS sort_order
FROM dues_payments dp
JOIN payments pay ON pay.id = dp.payment_id AND pay.payment_status = 'succeeded'
WHERE dp.dues_type = 'other'
GROUP BY dp.year, dp.dues_type

ORDER BY year DESC, sort_order, dues_type;
