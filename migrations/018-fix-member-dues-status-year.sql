-- Fix memberDuesStatus view: replace EXTRACT(year FROM now()) with years from
-- fee_tiers so the view works for any active year, not just the calendar year.
--
-- The view joins profiles with dues_payments and shelters. Previously it used
-- EXTRACT(year FROM now()) to filter by the current calendar year. Now it uses
-- CROSS JOIN on distinct active fee_tier years, returning rows per year.
-- Callers filter by year at query time.

CREATE OR REPLACE VIEW member_dues_status AS
SELECT
  p.id AS user_id,
  p.name,
  p.email,
  p.status AS member_status,
  p.org_id,
  dp_years.year,
  (EXISTS (
    SELECT 1
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND dp.dues_type = ANY (ARRAY['base_dues'::dues_type, 'standard_dues'::dues_type, 'supporter_dues'::dues_type, 'patron_dues'::dues_type])
      AND pay.payment_status = 'succeeded'
      AND dp.year = dp_years.year
  )) AS has_paid_base_dues,
  (EXISTS (
    SELECT 1
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND dp.dues_type = ANY (ARRAY['rv_30amp'::dues_type, 'rv_50amp'::dues_type])
      AND pay.payment_status = 'succeeded'
      AND dp.year = dp_years.year
  )) AS has_paid_rv_dues,
  (
    SELECT dp.dues_type::text
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND dp.dues_type = ANY (ARRAY['rv_30amp'::dues_type, 'rv_50amp'::dues_type])
      AND pay.payment_status = 'succeeded'
      AND dp.year = dp_years.year
    LIMIT 1
  ) AS rv_type,
  COALESCE((
    SELECT sum(dp.total)
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND pay.payment_status = 'succeeded'
      AND dp.year = dp_years.year
      AND dp.dues_type = ANY (ARRAY['base_dues'::dues_type, 'standard_dues'::dues_type, 'supporter_dues'::dues_type, 'patron_dues'::dues_type, 'rv_30amp'::dues_type, 'rv_50amp'::dues_type])
  ), 0) AS total_paid,
  COALESCE((
    SELECT sum(dp.total)
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND pay.payment_status = 'succeeded'
      AND dp.year = dp_years.year
      AND dp.dues_type = 'donation'::dues_type
  ), 0) AS total_donations,
  (EXISTS (
    SELECT 1
    FROM shelters s
    WHERE s.owner_user_id = p.id
      AND s.shelter_type = ANY (ARRAY['rv', 'trailer'])
      AND s.year = dp_years.year
  )) AS owns_rv_shelter,
  (
    SELECT s.rv_amperage
    FROM shelters s
    WHERE s.owner_user_id = p.id
      AND s.shelter_type = ANY (ARRAY['rv', 'trailer'])
      AND s.year = dp_years.year
    LIMIT 1
  ) AS rv_amperage
FROM profiles p
CROSS JOIN (SELECT DISTINCT year FROM fee_tiers WHERE is_active = true) dp_years
WHERE p.status = ANY (ARRAY['approved', 'active'])
   OR p.role = ANY (ARRAY['admin', 'super_admin'])
ORDER BY p.name;
