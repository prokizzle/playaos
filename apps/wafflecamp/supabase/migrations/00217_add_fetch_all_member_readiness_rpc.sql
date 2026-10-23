-- RPC function replacing the Drizzle raw SQL query in src/lib/gates/bulk.ts.
-- Returns all active/approved members with their readiness-related fields joined
-- from member_camp_years, member_dues_status, shelters, interviewers, and
-- admin_google_tokens. Uses a LATERAL join for RV shelter lookup and an EXISTS
-- sub-query for waiver signing — both too complex for PostgREST.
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
  LEFT JOIN member_camp_years mcy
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
