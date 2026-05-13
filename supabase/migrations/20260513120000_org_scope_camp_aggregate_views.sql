-- Tenant-scope camp aggregate views: expose org_id and tighten member_camp_years joins.
-- kitchen_ingredient_needs depends on daily_headcount — drop dependent view first.

DROP VIEW IF EXISTS "public"."kitchen_ingredient_needs";

DROP VIEW IF EXISTS "public"."daily_headcount";

CREATE OR REPLACE FUNCTION public.is_camp_headcount_profile_role(role text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $function$
  SELECT role = ANY (ARRAY['member'::text, 'admin'::text]);
$function$;

ALTER FUNCTION public.is_camp_headcount_profile_role(text) OWNER TO "postgres";

CREATE VIEW "public"."daily_headcount" AS
SELECT
  p.org_id,
  d.date_value,
  count(DISTINCT p.id) AS total_present,
  count(DISTINCT CASE WHEN 'vegan'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS vegans,
  count(DISTINCT CASE WHEN 'vegetarian'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS vegetarians,
  count(DISTINCT CASE WHEN 'gluten-free'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS gluten_free,
  count(DISTINCT CASE WHEN 'dairy-free'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS dairy_free,
  count(DISTINCT CASE WHEN 'nut-allergy'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS nut_allergies
FROM (
  SELECT generate_series(
    make_date(EXTRACT(year FROM CURRENT_DATE)::integer, 8, 20)::timestamp with time zone,
    make_date(EXTRACT(year FROM CURRENT_DATE)::integer, 9, 8)::timestamp with time zone,
    '1 day'::interval
  )::date AS date_value
) d
CROSS JOIN "public"."profiles" p
JOIN "public"."member_camp_years" cy
  ON cy.user_id = p.id
  AND cy.org_id = p.org_id
  AND cy.year = EXTRACT(year FROM CURRENT_DATE)::integer
WHERE public.is_camp_headcount_profile_role(p.role)
  AND (cy.arrival_date IS NULL OR cy.arrival_date <= d.date_value)
  AND (cy.departure_date IS NULL OR cy.departure_date >= d.date_value)
GROUP BY p.org_id, d.date_value
ORDER BY p.org_id, d.date_value;

ALTER VIEW "public"."daily_headcount" OWNER TO "postgres";

CREATE VIEW "public"."kitchen_ingredient_needs" AS
SELECT
  m.org_id,
  m.name AS menu_item,
  m.meal_type,
  m.date,
  h.total_present AS headcount,
  m.per_capita_quantity,
  ceiling(h.total_present::numeric * COALESCE(m.per_capita_quantity, 1::numeric)) AS quantity_needed,
  m.description
FROM "public"."menu_items" m
LEFT JOIN "public"."daily_headcount" h ON h.date_value = m.date AND h.org_id = m.org_id
WHERE m.year = EXTRACT(year FROM CURRENT_DATE)::integer
ORDER BY m.org_id, m.date, m.meal_type;

ALTER VIEW "public"."kitchen_ingredient_needs" OWNER TO "postgres";

DROP VIEW IF EXISTS "public"."kitchen_allergy_alerts";

CREATE VIEW "public"."kitchen_allergy_alerts" AS
SELECT
  p.org_id,
  cy.arrival_date AS date,
  EXTRACT(year FROM cy.arrival_date) AS year,
  array_agg(DISTINCT restriction.restriction) FILTER (WHERE restriction.restriction IS NOT NULL) AS dietary_restrictions,
  count(DISTINCT p.id) FILTER (WHERE p.has_epipen = true) AS epipen_count,
  count(DISTINCT p.id) AS total_with_restrictions
FROM "public"."profiles" p
JOIN "public"."member_camp_years" cy
  ON cy.user_id = p.id
  AND cy.org_id = p.org_id
  AND cy.year = EXTRACT(year FROM CURRENT_DATE)::integer
CROSS JOIN LATERAL unnest(p.dietary_restrictions) restriction(restriction)
WHERE cy.arrival_date IS NOT NULL
  AND p.dietary_restrictions IS NOT NULL
  AND array_length(p.dietary_restrictions, 1) > 0
GROUP BY p.org_id, cy.arrival_date, EXTRACT(year FROM cy.arrival_date);

ALTER VIEW "public"."kitchen_allergy_alerts" OWNER TO "postgres";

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
  AND cy.year = EXTRACT(year FROM CURRENT_DATE)::integer
WHERE public.is_camp_headcount_profile_role(p.role)
  AND (
    cy.is_build_week = true
    OR cy.arrival_date < make_date(EXTRACT(year FROM CURRENT_DATE)::integer, 8, 25)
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
  AND cy.year = EXTRACT(year FROM CURRENT_DATE)::integer
WHERE public.is_camp_headcount_profile_role(p.role)
  AND (
    cy.is_strike = true
    OR cy.departure_date > make_date(EXTRACT(year FROM CURRENT_DATE)::integer, 9, 1)
  )
GROUP BY cy.org_id
ORDER BY cy.org_id;

ALTER VIEW "public"."strike_crew_headcount" OWNER TO "postgres";

DROP VIEW IF EXISTS "public"."tshirt_size_totals";

CREATE VIEW "public"."tshirt_size_totals" AS
SELECT
  sized.org_id,
  sized.size_label AS size,
  count(*) AS count
FROM (
  SELECT
    cy.org_id,
    COALESCE(p.tshirt_size, 'Not specified'::text) AS size_label
  FROM "public"."profiles" p
  JOIN "public"."member_camp_years" cy
    ON cy.user_id = p.id
    AND cy.org_id = p.org_id
    AND cy.year = EXTRACT(year FROM CURRENT_DATE)::integer
  WHERE public.is_camp_headcount_profile_role(p.role)
) sized
GROUP BY sized.org_id, sized.size_label
ORDER BY sized.org_id, MIN(
  CASE sized.size_label
    WHEN 'XS'::text THEN 1
    WHEN 'S'::text THEN 2
    WHEN 'M'::text THEN 3
    WHEN 'L'::text THEN 4
    WHEN 'XL'::text THEN 5
    WHEN '2XL'::text THEN 6
    WHEN '3XL'::text THEN 7
    ELSE 8
  END
);

ALTER VIEW "public"."tshirt_size_totals" OWNER TO "postgres";

DROP VIEW IF EXISTS "public"."shelter_occupancy";

CREATE VIEW "public"."shelter_occupancy" AS
SELECT
  s.org_id,
  s.id AS shelter_id,
  s.name AS shelter_name,
  s.shelter_type,
  s.rv_amperage,
  s.max_occupants,
  owner.name AS owner_name,
  owner.id AS owner_id,
  array_agg(DISTINCT member.name ORDER BY member.name) FILTER (WHERE member.name IS NOT NULL) AS members,
  count(DISTINCT sa.user_id) AS occupant_count
FROM "public"."shelters" s
LEFT JOIN "public"."profiles" owner ON owner.id = s.owner_user_id AND owner.org_id = s.org_id
LEFT JOIN "public"."shelter_assignments" sa ON sa.shelter_id = s.id AND sa.org_id = s.org_id
LEFT JOIN "public"."profiles" member ON member.id = sa.user_id AND member.org_id = s.org_id
WHERE s.year = EXTRACT(year FROM now())::integer
GROUP BY s.org_id, s.id, s.name, s.shelter_type, s.rv_amperage, s.max_occupants, owner.name, owner.id
ORDER BY s.org_id, s.name;

ALTER VIEW "public"."shelter_occupancy" OWNER TO "postgres";

-- Aggregate views are server-only: queried via Drizzle (service_role) with explicit
-- orgId filters in application code. Do NOT grant SELECT to "authenticated" — these
-- views have no caller-org predicate, so a direct PostgREST query from an authenticated
-- session would return cross-tenant data.

GRANT SELECT ON TABLE "public"."daily_headcount" TO "service_role";

GRANT SELECT ON TABLE "public"."kitchen_ingredient_needs" TO "service_role";

GRANT SELECT ON TABLE "public"."kitchen_allergy_alerts" TO "service_role";

GRANT SELECT ON TABLE "public"."build_week_headcount" TO "service_role";

GRANT SELECT ON TABLE "public"."strike_crew_headcount" TO "service_role";

GRANT SELECT ON TABLE "public"."tshirt_size_totals" TO "service_role";

GRANT SELECT ON TABLE "public"."shelter_occupancy" TO "service_role";

GRANT EXECUTE ON FUNCTION public.is_camp_headcount_profile_role(text) TO "service_role";
