-- Scope rv_amperage_totals and shelter_type_distribution views to current year.
-- Previously these joined all years, inflating counts when multiple camp years
-- had shelter records in the same org.
--
-- DROP + CREATE (not OR REPLACE): column order changed vs remote_schema (org_id first).

DROP VIEW IF EXISTS "public"."rv_amperage_totals";
CREATE VIEW "public"."rv_amperage_totals" AS
SELECT
  s.org_id,
  COALESCE(rv_amperage::text, 'Unknown'::text) AS amperage,
  count(*) AS rv_count,
  COALESCE(sum(rv_length_ft), 0::bigint) AS total_length_ft
FROM shelters s
WHERE shelter_type = 'rv'::text
  AND s.year = EXTRACT(year FROM now())::integer
GROUP BY s.org_id, rv_amperage
ORDER BY s.org_id, rv_amperage;

ALTER VIEW "public"."rv_amperage_totals" OWNER TO "postgres";

-- Server-only: queried via Drizzle (service_role) with explicit orgId filter.
-- Do NOT grant to "authenticated" — view has no caller-org predicate, would
-- expose cross-tenant data via PostgREST.
GRANT SELECT ON TABLE "public"."rv_amperage_totals" TO "service_role";

DROP VIEW IF EXISTS "public"."shelter_type_distribution";
CREATE VIEW "public"."shelter_type_distribution" AS
SELECT
  s.org_id,
  s.shelter_type,
  count(*) AS shelter_count,
  COALESCE(sum(s.max_occupants), 0::bigint) AS total_capacity,
  count(DISTINCT sa.user_id) AS current_occupants
FROM shelters s
LEFT JOIN shelter_assignments sa ON s.id = sa.shelter_id AND sa.org_id = s.org_id
WHERE s.year = EXTRACT(year FROM now())::integer
GROUP BY s.org_id, s.shelter_type
ORDER BY s.org_id, (count(*)) DESC;

ALTER VIEW "public"."shelter_type_distribution" OWNER TO "postgres";

-- Server-only: queried via Drizzle (service_role) with explicit orgId filter.
-- Do NOT grant to "authenticated" — view has no caller-org predicate, would
-- expose cross-tenant data via PostgREST.
GRANT SELECT ON TABLE "public"."shelter_type_distribution" TO "service_role";
