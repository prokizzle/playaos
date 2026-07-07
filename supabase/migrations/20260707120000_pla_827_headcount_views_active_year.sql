-- PLA-827: Key build/strike headcount aggregate views on each org's active camp year
-- instead of EXTRACT(year FROM CURRENT_DATE). Event-phase cutoffs use that year.

set lock_timeout = '2s';
set statement_timeout = '60s';

DROP VIEW IF EXISTS "public"."build_week_headcount";

CREATE VIEW "public"."build_week_headcount" AS
SELECT
  cy.org_id,
  count(DISTINCT p.id) AS sap_count,
  count(DISTINCT CASE WHEN cy.is_build_week = true THEN p.id ELSE NULL::uuid END) AS confirmed_build_week,
  count(DISTINCT CASE WHEN cy.build_arrival_date IS NOT NULL THEN p.id ELSE NULL::uuid END) AS has_build_arrival
FROM "public"."profiles" p
JOIN "public"."member_camp_years" cy
  ON cy.user_id = p.id
  AND cy.org_id = p.org_id
JOIN "public"."camp_years" active_cy
  ON active_cy.org_id = cy.org_id
  AND active_cy.status = 'active'
  AND cy.year = active_cy.year
WHERE public.is_camp_headcount_profile_role(p.role)
  AND (
    cy.is_build_week = true
    OR cy.arrival_date < make_date(active_cy.year, 8, 25)
  )
GROUP BY cy.org_id
ORDER BY cy.org_id;

ALTER VIEW "public"."build_week_headcount" OWNER TO "postgres";

DROP VIEW IF EXISTS "public"."strike_crew_headcount";

CREATE VIEW "public"."strike_crew_headcount" AS
SELECT
  cy.org_id,
  count(DISTINCT p.id) AS strike_crew_count
FROM "public"."profiles" p
JOIN "public"."member_camp_years" cy
  ON cy.user_id = p.id
  AND cy.org_id = p.org_id
JOIN "public"."camp_years" active_cy
  ON active_cy.org_id = cy.org_id
  AND active_cy.status = 'active'
  AND cy.year = active_cy.year
WHERE public.is_camp_headcount_profile_role(p.role)
  AND (
    cy.is_strike = true
    OR cy.departure_date > make_date(active_cy.year, 9, 1)
  )
GROUP BY cy.org_id
ORDER BY cy.org_id;

ALTER VIEW "public"."strike_crew_headcount" OWNER TO "postgres";

GRANT SELECT ON TABLE "public"."build_week_headcount" TO "service_role";
GRANT SELECT ON TABLE "public"."strike_crew_headcount" TO "service_role";
