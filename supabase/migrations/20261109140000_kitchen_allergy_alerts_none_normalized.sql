-- playa-0i3qp.11.47: kitchen allergy views ignore 'None', ' none ' and blank answers.
--
-- Both views excluded the placeholder with `btrim(value) <> '' AND value <> 'none'`. That compare
-- is case-sensitive and runs before trimming, so 'None', 'NONE' and ' none ' counted as
-- restrictions and showed up in the kitchen's list. Both views now use
-- `btrim(value) <> '' AND lower(btrim(value)) <> 'none'` and aggregate the trimmed value, so
-- ' Peanuts' and 'Peanuts' list once.
--
-- Rows already stored keep their raw text; the views normalize on read. New answers are
-- normalized on write by normalizeDietaryRestrictions (packages/portal-data).
--
-- Only the predicate and the aggregated expression change. Columns, types, security_invoker,
-- owner, grants and comments are unchanged from 20261106230000 (event) and 20261109130000
-- (annual), so CREATE OR REPLACE keeps any dependent objects.
SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE OR REPLACE VIEW public.event_kitchen_allergy_alerts
WITH (security_invoker = true)
AS
SELECT
  p.org_id,
  p.event_id,
  p.arrival_date AS date,
  COALESCE(
    array_agg(DISTINCT btrim(restriction.value) ORDER BY btrim(restriction.value))
      FILTER (WHERE btrim(restriction.value) <> '' AND lower(btrim(restriction.value)) <> 'none'),
    ARRAY[]::text[]
  ) AS dietary_restrictions,
  count(DISTINCT p.profile_id) FILTER (WHERE profile.has_epipen = true) AS epipen_count,
  count(DISTINCT p.profile_id)
    FILTER (WHERE btrim(restriction.value) <> '' AND lower(btrim(restriction.value)) <> 'none')
    AS total_with_restrictions
FROM public.event_participations p
JOIN public.profiles profile ON profile.org_id = p.org_id AND profile.id = p.profile_id
LEFT JOIN LATERAL unnest(COALESCE(p.dietary_restrictions, profile.dietary_restrictions)) AS restriction(value) ON true
WHERE p.event_id IS NOT NULL
  AND p.status = 'confirmed'
  AND p.attendance_response = 'attending'
  AND p.arrival_date IS NOT NULL
  AND (profile.has_epipen = true OR (
    btrim(restriction.value) <> '' AND lower(btrim(restriction.value)) <> 'none'
  ))
GROUP BY p.org_id, p.event_id, p.arrival_date;

REVOKE ALL ON public.event_kitchen_allergy_alerts FROM PUBLIC, anon, authenticated, rls_client;
GRANT SELECT ON public.event_kitchen_allergy_alerts TO service_role;

CREATE OR REPLACE VIEW "public"."kitchen_allergy_alerts"
WITH (security_invoker = true)
AS
SELECT
  p.org_id,
  cy.arrival_date AS date,
  cy.year,
  COALESCE(
    array_agg(DISTINCT btrim(restriction.value) ORDER BY btrim(restriction.value))
      FILTER (WHERE btrim(restriction.value) <> '' AND lower(btrim(restriction.value)) <> 'none'),
    ARRAY[]::text[]
  ) AS dietary_restrictions,
  count(DISTINCT p.id) FILTER (WHERE p.has_epipen = true) AS epipen_count,
  count(DISTINCT p.id)
    FILTER (WHERE btrim(restriction.value) <> '' AND lower(btrim(restriction.value)) <> 'none')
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
    btrim(restriction.value) <> '' AND lower(btrim(restriction.value)) <> 'none'
  ))
GROUP BY p.org_id, cy.year, cy.arrival_date;

REVOKE ALL ON TABLE "public"."kitchen_allergy_alerts" FROM PUBLIC, "anon", "authenticated", "rls_client";
GRANT SELECT ON TABLE "public"."kitchen_allergy_alerts" TO "service_role";
