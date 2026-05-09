-- PLA-417: member_dues_status — replace N+1 correlated subqueries with LATERAL JOINs
--
-- The previous view ran 5 correlated subqueries per profile row against
-- dues_payments JOIN payments (plus 2 against shelters), producing O(N) per-row
-- scans. With 100 members that's 700+ sub-plan executions per view query.
--
-- Replacement: two LEFT JOIN LATERALs — dp_agg for all dues aggregation, s_agg
-- for shelter data — each executing once per profile row. The planner can index-scan
-- (user_id, org_id, year) once and compute all aggregated columns in a single pass.
--
-- Behavioral parity is verified by the integration test added in PLA-416:
-- src/lib/drizzle/__tests__/dues-views.integration.test.ts

DROP VIEW IF EXISTS "public"."member_dues_status";

CREATE VIEW "public"."member_dues_status" AS
SELECT
  p.id AS user_id,
  p.name,
  p.email,
  p.status AS member_status,
  p.org_id,
  cy.year,
  -- dp_agg computes all dues-based columns in one pass over (user_id, org_id, year).
  COALESCE(dp_agg.has_paid_base_dues, false) AS has_paid_base_dues,
  COALESCE(dp_agg.has_paid_rv_dues, false) AS has_paid_rv_dues,
  dp_agg.rv_type,
  COALESCE(dp_agg.total_paid, 0::numeric) AS total_paid,
  COALESCE(dp_agg.total_donations, 0::numeric) AS total_donations,
  -- s_agg computes shelter columns in one pass over (owner_user_id, org_id, year).
  COALESCE(s_agg.owns_rv_shelter, false) AS owns_rv_shelter,
  s_agg.rv_amperage
FROM profiles p
-- Derive the org's active camp year from camp_years rather than the server clock.
-- LEFT JOIN so profiles without an active year still appear (year = NULL, dues = false).
LEFT JOIN LATERAL (
  SELECT c.year
  FROM camp_years c
  WHERE c.org_id = p.org_id
    AND c.status = 'active'
  ORDER BY c.year DESC
  LIMIT 1
) cy ON true
-- Single-pass dues aggregation: replaces 5 correlated subqueries (PLA-417).
-- bool_or returns NULL on empty set → coalesced to false at outer SELECT.
-- Coupled to the dues_type catalog in dues_summary; update together if catalog changes.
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
-- Single-pass shelter aggregation: replaces 2 correlated subqueries.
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
WHERE (p.status = ANY (ARRAY['approved'::text, 'active'::text]))
   OR (p.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))
ORDER BY p.name;

GRANT ALL ON TABLE "public"."member_dues_status" TO "anon", "authenticated", "service_role";
