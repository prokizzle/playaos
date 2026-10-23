-- WAFW-255: Scope reports to current-year attendees only
--
-- Problem: member_dues_status view and fetch_all_member_readiness RPC use
-- LEFT JOIN member_camp_years, including ALL active/approved members even if
-- they're not attending this year. This inflates all report numbers.
--
-- Fix: Change LEFT JOIN to INNER JOIN so only members with a member_camp_years
-- row for the current year appear in reports.

-- 1. Recreate member_dues_status view with INNER JOIN
DROP VIEW IF EXISTS member_dues_status CASCADE;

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
INNER JOIN member_camp_years cy
  ON cy.user_id = p.id AND cy.year = EXTRACT(year FROM now())::integer
WHERE p.status = 'active' OR p.role = 'admin'
ORDER BY p.name;

-- 2. Update fetch_all_member_readiness RPC: LEFT JOIN → INNER JOIN on member_camp_years
CREATE OR REPLACE FUNCTION fetch_all_member_readiness(p_year INT)
RETURNS TABLE (
  id                       UUID,
  name                     TEXT,
  email                    TEXT,
  role                     TEXT,
  status                   TEXT,
  phone                    TEXT,
  emergency_contact_name   TEXT,
  emergency_contact_phone  TEXT,
  dietary_restrictions     TEXT[],
  tshirt_size              TEXT,
  profile_photo_path       TEXT,
  transport_mode           TEXT,
  arrival_date             DATE,
  departure_date           DATE,
  whatsapp_joined_at       TIMESTAMPTZ,
  meownual_acknowledged_at TIMESTAMPTZ,
  bike_rental_interest     BOOLEAN,
  has_paid_base_dues       BOOLEAN,
  has_paid_rv_dues         BOOLEAN,
  has_signed_waiver        BOOLEAN,
  rv_length_ft             NUMERIC,
  rv_amperage              INT,
  is_rv_dues_responsible   BOOLEAN,
  scheduling_type          TEXT,
  external_scheduling_url  TEXT,
  has_google_token         BOOLEAN
)
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT
    p.id,
    p.name,
    p.email,
    p.role,
    p.status,
    p.phone,
    p.emergency_contact_name,
    p.emergency_contact_phone,
    p.dietary_restrictions,
    p.tshirt_size,
    p.profile_photo_path,
    mcy.transport_mode,
    mcy.arrival_date,
    mcy.departure_date,
    p.whatsapp_joined_at,
    p.meownual_acknowledged_at,
    p.bike_rental_interest,
    COALESCE(ds.has_paid_base_dues, false) AS has_paid_base_dues,
    COALESCE(ds.has_paid_rv_dues, false)   AS has_paid_rv_dues,
    EXISTS (
      SELECT 1
      FROM document_signatures dsig
      JOIN documents doc ON doc.id = dsig.document_id
      WHERE dsig.user_id = p.id
        AND doc.year      = p_year
        AND doc.is_active = true
        AND doc.document_type = 'required'
        AND doc.name ILIKE '%waiver%'
    ) AS has_signed_waiver,
    rv.rv_length_ft,
    rv.rv_amperage,
    (rv.owner_user_id IS NOT NULL) AS is_rv_dues_responsible,
    i.scheduling_type,
    i.external_scheduling_url,
    (gt.user_id IS NOT NULL) AS has_google_token
  FROM profiles p
  INNER JOIN member_camp_years mcy
         ON mcy.user_id = p.id AND mcy.year = p_year
  LEFT JOIN member_dues_status ds
         ON ds.user_id = p.id
  LEFT JOIN LATERAL (
    SELECT s.owner_user_id, s.rv_length_ft, s.rv_amperage
    FROM shelters s
    LEFT JOIN shelter_assignments sa
           ON sa.shelter_id = s.id AND sa.user_id = p.id
    WHERE s.shelter_type IN ('rv', 'trailer')
      AND s.year = p_year
      AND (
        sa.is_owner = true
        OR s.rv_dues_payer_user_id = p.id
      )
    LIMIT 1
  ) rv ON true
  LEFT JOIN interviewers i
         ON i.user_id = p.id AND i.is_active = true
  LEFT JOIN admin_google_tokens gt
         ON gt.user_id = p.id
  WHERE p.status IN ('active', 'approved')
    AND p.role IN ('member', 'admin')
  ORDER BY p.name;
$$;

GRANT EXECUTE ON FUNCTION fetch_all_member_readiness(INT) TO service_role;
