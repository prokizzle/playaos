-- Consolidate approved → active profile status
-- These two statuses are functionally identical, created by different code paths.
-- After this migration, only 'active' is used for current members.

-- 1. Migrate data
UPDATE profiles SET status = 'active' WHERE status = 'approved';

-- 2. Tighten constraint (remove 'approved')
ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_status_check;
ALTER TABLE profiles ADD CONSTRAINT profiles_status_check
  CHECK (status IN (
    'registered', 'pending', 'invite_sent', 'interview_scheduled',
    'interviewed', 'active', 'waitlisted', 'rejected', 'inactive'
  ));

-- 3. Update member_dues_status view — remove 'approved' from WHERE clause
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
WHERE p.status = 'active' OR p.role = 'admin'
ORDER BY p.name;
