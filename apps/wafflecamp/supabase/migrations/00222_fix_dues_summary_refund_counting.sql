-- WAFW-256: Fix dues summary view counting refunded payments
--
-- Bug 1: LEFT JOIN payments with payment_status='succeeded' means refunded
-- payments have dp.total but pay is NULL. SUM(dp.total) still counts them.
-- Fix: Use SUM(CASE WHEN pay.id IS NOT NULL THEN dp.total ELSE 0 END)
--
-- Bug 2: Base dues tiers (base_dues, standard_dues, etc.) are not in fee_tiers
-- table, so the first UNION section doesn't show them. The donations/other
-- sections DO show them but miss the tier pricing info.
-- Fix: Add a section for dues types not covered by fee_tiers.

-- 0. Seed missing base dues fee_tiers for 2026
INSERT INTO fee_tiers (name, display_name, amount, year, is_active)
VALUES
  ('base', 'Base Dues', 995, 2026, true),
  ('standard', 'Standard Dues', 1747, 2026, true),
  ('supporter', 'Supporter Dues', 2747, 2026, true),
  ('patron', 'Patron Dues', 3747, 2026, true)
ON CONFLICT DO NOTHING;

DROP VIEW IF EXISTS dues_summary CASCADE;

CREATE VIEW dues_summary AS
-- Fee tiers: show every active tier with correct succeeded-only totals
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
  COUNT(CASE WHEN pay.id IS NOT NULL THEN dp.id END) AS payment_count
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
  COUNT(dp.id) AS payment_count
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
  COUNT(dp.id) AS payment_count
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
  COUNT(dp.id) AS payment_count
FROM dues_payments dp
JOIN payments pay ON pay.id = dp.payment_id AND pay.payment_status = 'succeeded'
WHERE dp.dues_type = 'other'
GROUP BY dp.year, dp.dues_type

ORDER BY year DESC, dues_type;
