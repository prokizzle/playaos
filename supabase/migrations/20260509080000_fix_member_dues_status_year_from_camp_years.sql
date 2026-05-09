-- PLA-418: member_dues_status — derive year from camp_years, not server clock
--
-- EXTRACT(year FROM now()) is an anti-pattern flagged in CLAUDE.md: the server's
-- local clock can return the wrong calendar year for a UTC timestamp near
-- midnight on New Year's Eve (e.g. Dec 31 23:59 UTC on a US-west-offset server
-- is already Jan 1 locally). For a view that filters all dues data, this means
-- every subquery can silently return wrong-year data for the entire first day or
-- two of January.
--
-- Fix: replace every EXTRACT(year FROM now()) reference with the active camp year
-- derived from camp_years (status = 'active') via a LATERAL join. Callers that
-- already filter with `WHERE year = activeYear.year` continue to work correctly;
-- the view now also computes its internal subquery filters from the same source.
--
-- Also adds org_id scoping to all tenant-scoped subquery joins (dues_payments,
-- payments, shelters) per CLAUDE.md multi-tenancy rules.

DROP VIEW IF EXISTS "public"."member_dues_status";

CREATE VIEW "public"."member_dues_status" AS
SELECT
  p.id AS user_id,
  p.name,
  p.email,
  p.status AS member_status,
  p.org_id,
  cy.year,
  EXISTS (
    -- Canonical tier dues_types — coupled to the active_tiers CASE in
    -- dues_summary and the seed VALUES. Update all three together if the catalog changes.
    SELECT 1 FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id AND pay.org_id = p.org_id
    WHERE dp.user_id = p.id
      AND dp.org_id = p.org_id
      AND dp.dues_type = ANY (ARRAY['base_dues'::dues_type, 'standard_dues'::dues_type, 'supporter_dues'::dues_type, 'patron_dues'::dues_type])
      AND pay.payment_status = 'succeeded'
      AND pay.refunded_at IS NULL
      AND dp.refunded = false
      AND dp.year = cy.year
  ) AS has_paid_base_dues,
  EXISTS (
    SELECT 1 FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id AND pay.org_id = p.org_id
    WHERE dp.user_id = p.id
      AND dp.org_id = p.org_id
      AND dp.dues_type = ANY (ARRAY['rv_30amp'::dues_type, 'rv_50amp'::dues_type])
      AND pay.payment_status = 'succeeded'
      AND pay.refunded_at IS NULL
      AND dp.refunded = false
      AND dp.year = cy.year
  ) AS has_paid_rv_dues,
  (SELECT dp.dues_type::text FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id AND pay.org_id = p.org_id
    WHERE dp.user_id = p.id
      AND dp.org_id = p.org_id
      AND dp.dues_type = ANY (ARRAY['rv_30amp'::dues_type, 'rv_50amp'::dues_type])
      AND pay.payment_status = 'succeeded'
      AND pay.refunded_at IS NULL
      AND dp.refunded = false
      AND dp.year = cy.year
    LIMIT 1) AS rv_type,
  COALESCE((
    SELECT sum(dp.total) FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id AND pay.org_id = p.org_id
    WHERE dp.user_id = p.id
      AND dp.org_id = p.org_id
      AND pay.payment_status = 'succeeded'
      AND pay.refunded_at IS NULL
      AND dp.refunded = false
      AND dp.year = cy.year
      AND dp.dues_type = ANY (ARRAY['base_dues'::dues_type, 'standard_dues'::dues_type, 'supporter_dues'::dues_type, 'patron_dues'::dues_type, 'rv_30amp'::dues_type, 'rv_50amp'::dues_type])
  ), 0::numeric) AS total_paid,
  COALESCE((
    SELECT sum(dp.total) FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id AND pay.org_id = p.org_id
    WHERE dp.user_id = p.id
      AND dp.org_id = p.org_id
      AND pay.payment_status = 'succeeded'
      AND pay.refunded_at IS NULL
      AND dp.refunded = false
      AND dp.year = cy.year
      AND dp.dues_type = 'donation'::dues_type
  ), 0::numeric) AS total_donations,
  EXISTS (
    SELECT 1 FROM shelters s
    WHERE s.owner_user_id = p.id
      AND s.org_id = p.org_id
      AND s.shelter_type = ANY (ARRAY['rv'::text, 'trailer'::text])
      AND s.year = cy.year
  ) AS owns_rv_shelter,
  (SELECT s.rv_amperage FROM shelters s
    WHERE s.owner_user_id = p.id
      AND s.org_id = p.org_id
      AND s.shelter_type = ANY (ARRAY['rv'::text, 'trailer'::text])
      AND s.year = cy.year
    LIMIT 1) AS rv_amperage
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
WHERE (p.status = ANY (ARRAY['approved'::text, 'active'::text]))
   OR (p.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))
ORDER BY p.name;

GRANT ALL ON TABLE "public"."member_dues_status" TO "anon", "authenticated", "service_role";
