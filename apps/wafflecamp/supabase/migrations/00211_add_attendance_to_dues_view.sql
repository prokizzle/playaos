-- Add attendance_response and has_logged_in to member_dues_status view
-- Enables segmentation of dues by attendance status and login engagement

-- Helper function to check login status from auth.users
-- Uses SECURITY DEFINER because auth schema is not directly accessible in views
CREATE OR REPLACE FUNCTION public.has_user_logged_in(uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT (last_sign_in_at IS NOT NULL)
  FROM auth.users
  WHERE id = uid;
$$;

-- Must DROP + CREATE (not CREATE OR REPLACE) because we're adding new columns
DROP VIEW IF EXISTS member_dues_status;
CREATE VIEW member_dues_status AS
SELECT
  p.id AS user_id, p.name, p.email,
  p.status AS member_status,
  EXTRACT(year FROM now())::integer AS year,
  cy.attendance_response,
  COALESCE(public.has_user_logged_in(p.id), false) AS has_logged_in,
  EXISTS (
    SELECT 1 FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
    AND dp.dues_type IN ('base_dues', 'standard_dues', 'supporter_dues', 'patron_dues')
    AND pay.payment_status = 'succeeded'
    AND dp.year = EXTRACT(year FROM now())::integer
  ) AS has_paid_base_dues,
  EXISTS (
    SELECT 1 FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
    AND dp.dues_type IN ('rv_30amp', 'rv_50amp')
    AND pay.payment_status = 'succeeded'
    AND dp.year = EXTRACT(year FROM now())::integer
  ) AS has_paid_rv_dues,
  (
    SELECT dp.dues_type::text
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
    AND dp.dues_type IN ('rv_30amp', 'rv_50amp')
    AND pay.payment_status = 'succeeded'
    AND dp.year = EXTRACT(year FROM now())::integer
    LIMIT 1
  ) AS rv_type,
  COALESCE((
    SELECT sum(dp.total)
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
    AND pay.payment_status = 'succeeded'
    AND dp.year = EXTRACT(year FROM now())::integer
    AND dp.dues_type IN ('base_dues', 'standard_dues', 'supporter_dues', 'patron_dues', 'rv_30amp', 'rv_50amp')
  ), 0) AS total_paid,
  COALESCE((
    SELECT sum(dp.total)
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
    AND pay.payment_status = 'succeeded'
    AND dp.year = EXTRACT(year FROM now())::integer
    AND dp.dues_type = 'donation'
  ), 0) AS total_donations,
  EXISTS (
    SELECT 1 FROM shelters s
    WHERE s.owner_user_id = p.id
    AND s.shelter_type IN ('rv', 'trailer')
    AND s.year = EXTRACT(year FROM now())::integer
  ) AS owns_rv_shelter,
  (
    SELECT s.rv_amperage
    FROM shelters s
    WHERE s.owner_user_id = p.id
    AND s.shelter_type IN ('rv', 'trailer')
    AND s.year = EXTRACT(year FROM now())::integer
    LIMIT 1
  ) AS rv_amperage
FROM profiles p
LEFT JOIN member_camp_years cy
  ON cy.user_id = p.id AND cy.year = EXTRACT(year FROM now())::integer
WHERE p.status IN ('approved', 'active') OR p.role = 'admin'
ORDER BY p.name;
