SET lock_timeout = '2s';
SET statement_timeout = '20s';

-- PLA-792 (Slice 1): expose attendance_response on member_dues_status
--
-- The dues admin page segments dues metrics by attendance status (attending /
-- not_attending / undecided). member_dues_status carried no attendance column,
-- so this adds one via an additive LEFT JOIN LATERAL to member_camp_years for
-- the org's active camp year (the same `cy.year` the dues aggregation already
-- uses). LEFT JOIN LATERAL ... LIMIT 1 keeps row cardinality unchanged
-- (member_camp_years is unique on (user_id, year, org_id)).
--
-- CREATE OR REPLACE VIEW appends attendance_response to the END of the column
-- list, leaving the existing 13 columns (and their order/types) untouched, so
-- existing consumers are unaffected. Refund exclusion in dp_agg is preserved
-- verbatim (payment_status='succeeded' AND refunded_at IS NULL AND refunded=false).

CREATE OR REPLACE VIEW "public"."member_dues_status" AS
SELECT
  p.id AS user_id,
  p.name,
  p.email,
  p.status AS member_status,
  p.org_id,
  cy.year,
  COALESCE(dp_agg.has_paid_base_dues, false) AS has_paid_base_dues,
  COALESCE(dp_agg.has_paid_rv_dues, false) AS has_paid_rv_dues,
  dp_agg.rv_type,
  COALESCE(dp_agg.total_paid, 0::numeric) AS total_paid,
  COALESCE(dp_agg.total_donations, 0::numeric) AS total_donations,
  COALESCE(s_agg.owns_rv_shelter, false) AS owns_rv_shelter,
  s_agg.rv_amperage,
  -- New trailing column: the member's attendance response for the active year.
  att.attendance_response
FROM profiles p
LEFT JOIN LATERAL (
  SELECT c.year
  FROM camp_years c
  WHERE c.org_id = p.org_id
    AND c.status = 'active'
  ORDER BY c.year DESC
  LIMIT 1
) cy ON true
LEFT JOIN LATERAL (
  SELECT
    bool_or(dp.dues_type = ANY (ARRAY['base_dues'::dues_type, 'standard_dues'::dues_type, 'supporter_dues'::dues_type, 'patron_dues'::dues_type])) AS has_paid_base_dues,
    bool_or(dp.dues_type = ANY (ARRAY['rv_30amp'::dues_type, 'rv_50amp'::dues_type])) AS has_paid_rv_dues,
    (array_agg(dp.dues_type::text) FILTER (WHERE dp.dues_type = ANY (ARRAY['rv_30amp'::dues_type, 'rv_50amp'::dues_type])))[1] AS rv_type,
    COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = ANY (ARRAY['base_dues'::dues_type, 'standard_dues'::dues_type, 'supporter_dues'::dues_type, 'patron_dues'::dues_type, 'rv_30amp'::dues_type, 'rv_50amp'::dues_type])), 0::numeric) AS total_paid,
    COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = 'donation'::dues_type), 0::numeric) AS total_donations
  FROM dues_payments dp
  JOIN payments pay ON pay.id = dp.payment_id AND pay.org_id = p.org_id
  WHERE dp.user_id = p.id
    AND dp.org_id = p.org_id
    AND pay.payment_status = 'succeeded'
    AND pay.refunded_at IS NULL
    AND dp.refunded = false
    AND dp.year = cy.year
) dp_agg ON true
LEFT JOIN LATERAL (
  SELECT
    (count(*) > 0) AS owns_rv_shelter,
    (array_agg(s.rv_amperage))[1] AS rv_amperage
  FROM shelters s
  WHERE s.owner_user_id = p.id
    AND s.org_id = p.org_id
    AND s.shelter_type = ANY (ARRAY['rv'::text, 'trailer'::text])
    AND s.year = cy.year
) s_agg ON true
-- New: the member's attendance response for the active camp year (NULL if no row).
LEFT JOIN LATERAL (
  SELECT mcy.attendance_response
  FROM member_camp_years mcy
  WHERE mcy.user_id = p.id
    AND mcy.org_id = p.org_id
    AND mcy.year = cy.year
  LIMIT 1
) att ON true
WHERE (p.status = ANY (ARRAY['approved'::text, 'active'::text]))
   OR (p.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))
ORDER BY p.name;

GRANT ALL ON TABLE "public"."member_dues_status" TO "anon", "authenticated", "service_role";
