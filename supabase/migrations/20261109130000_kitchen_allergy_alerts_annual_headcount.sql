-- playa-0i3qp.11.46: the annual kitchen_allergy_alerts view counts who the camp feeds.
--
-- After 20261109120000 the annual view still differed from event_kitchen_allergy_alerts in three
-- ways, and kitchen staff on the annual path saw wrong allergy counts:
--   1. It counted every member_camp_years row with an arrival date. It now counts only members the
--      annual headcount counts: attendance_response = 'attending' and a headcount role
--      (is_camp_headcount_profile_role: member, admin, super_admin). That is the rule
--      daily_headcount, build_week_headcount and strike_crew_headcount already use, and it stands in
--      for the event view's status = 'confirmed', since annual rows carry no registration status.
--   2. It counted 'none' and blank answers as restrictions. They are now excluded with the event
--      view's exact predicate (btrim(value) <> '' AND value <> 'none').
--   3. It dropped EpiPen-only members who list no restriction (CROSS JOIN unnest). It now LEFT JOINs
--      the restrictions, keeps a member who has an EpiPen or a real restriction, and counts only real
--      restrictions in total_with_restrictions.
-- The event view prefers the participation's own dietary answer. member_camp_years has no per-year
-- dietary column, so the annual view reads profiles.dietary_restrictions, the event view's fallback.
--
-- Columns, types, security_invoker, owner and grants are unchanged from 20261109120000.
-- dietary_restrictions is now never NULL: a row with no real restriction carries '{}'.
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
  COALESCE(
    array_agg(DISTINCT restriction.value ORDER BY restriction.value)
      FILTER (WHERE restriction.value IS NOT NULL AND btrim(restriction.value) <> '' AND restriction.value <> 'none'),
    ARRAY[]::text[]
  ) AS dietary_restrictions,
  count(DISTINCT p.id) FILTER (WHERE p.has_epipen = true) AS epipen_count,
  count(DISTINCT p.id)
    FILTER (WHERE restriction.value IS NOT NULL AND btrim(restriction.value) <> '' AND restriction.value <> 'none')
    AS total_with_restrictions
FROM "public"."profiles" p
JOIN "public"."member_camp_years" cy
  ON cy.user_id = p.id
  AND cy.org_id = p.org_id
LEFT JOIN LATERAL unnest(p.dietary_restrictions) AS restriction(value) ON true
WHERE cy.arrival_date IS NOT NULL
  AND cy.attendance_response = 'attending'
  AND public.is_camp_headcount_profile_role(p.role)
  AND (p.has_epipen = true OR (
    restriction.value IS NOT NULL AND btrim(restriction.value) <> '' AND restriction.value <> 'none'
  ))
GROUP BY p.org_id, cy.year, cy.arrival_date;

ALTER VIEW "public"."kitchen_allergy_alerts" OWNER TO "postgres";

REVOKE ALL ON TABLE "public"."kitchen_allergy_alerts" FROM PUBLIC, "anon", "authenticated", "rls_client";
GRANT SELECT ON TABLE "public"."kitchen_allergy_alerts" TO "service_role";
