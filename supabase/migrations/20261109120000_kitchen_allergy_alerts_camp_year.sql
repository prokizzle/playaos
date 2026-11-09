-- playa-0i3qp.11.16: the annual kitchen_allergy_alerts view no longer reads the clock.
--
-- The view joined member_camp_years on cy.year = EXTRACT(year FROM CURRENT_DATE), so the annual
-- kitchen page showed nothing for any camp year other than the database's calendar year, and the
-- reader had to re-filter in application code (ADR-132: no clock or active-year defaults). The
-- view now carries every camp year and keys `year` on member_camp_years.year, the camp year the
-- row belongs to, instead of the arrival date's calendar year. The caller filters on its resolved
-- scope year.
--
-- The row set is otherwise unchanged; aligning it with event_kitchen_allergy_alerts (attendance,
-- 'none' answers, EpiPen-only members) is a separate change.
--
-- DROP + CREATE because `year` changes type (numeric -> integer), which CREATE OR REPLACE cannot
-- do. Dropping loses the view's options and grants, so security_invoker, owner and grants restate
-- 20261103120000_lock_down_public_views_and_definer_functions.sql: service_role SELECT only.
SET lock_timeout = '2s';
SET statement_timeout = '20s';

DROP VIEW IF EXISTS "public"."kitchen_allergy_alerts";

CREATE VIEW "public"."kitchen_allergy_alerts"
WITH (security_invoker = true)
AS
SELECT
  p.org_id,
  cy.arrival_date AS date,
  cy.year,
  array_agg(DISTINCT restriction.restriction) FILTER (WHERE restriction.restriction IS NOT NULL) AS dietary_restrictions,
  count(DISTINCT p.id) FILTER (WHERE p.has_epipen = true) AS epipen_count,
  count(DISTINCT p.id) AS total_with_restrictions
FROM "public"."profiles" p
JOIN "public"."member_camp_years" cy
  ON cy.user_id = p.id
  AND cy.org_id = p.org_id
CROSS JOIN LATERAL unnest(p.dietary_restrictions) restriction(restriction)
WHERE cy.arrival_date IS NOT NULL
  AND p.dietary_restrictions IS NOT NULL
  AND array_length(p.dietary_restrictions, 1) > 0
GROUP BY p.org_id, cy.year, cy.arrival_date;

ALTER VIEW "public"."kitchen_allergy_alerts" OWNER TO "postgres";

REVOKE ALL ON TABLE "public"."kitchen_allergy_alerts" FROM PUBLIC, "anon", "authenticated", "rls_client";
GRANT SELECT ON TABLE "public"."kitchen_allergy_alerts" TO "service_role";
