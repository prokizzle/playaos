-- Event-keyed extensions for attendee logistics, with the old annual views retained for legacy routes.
SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE VIEW public.event_rv_amperage_totals
WITH (security_invoker = true)
AS
SELECT
  s.org_id,
  s.event_id,
  COALESCE(s.rv_amperage::text, 'Unknown'::text) AS amperage,
  count(*) AS rv_count,
  COALESCE(sum(s.rv_length_ft), 0::bigint) AS total_length_ft
FROM public.shelters s
WHERE s.event_id IS NOT NULL
  AND s.shelter_type = 'rv'
GROUP BY s.org_id, s.event_id, s.rv_amperage;

CREATE VIEW public.event_shelter_type_distribution
WITH (security_invoker = true)
AS
SELECT
  o.org_id,
  o.event_id,
  o.shelter_type,
  count(*) AS shelter_count,
  COALESCE(sum(o.max_occupants), 0::bigint) AS total_capacity,
  COALESCE(sum(o.occupant_count), 0::bigint) AS current_occupants
FROM public.event_shelter_occupancy o
GROUP BY o.org_id, o.event_id, o.shelter_type;

CREATE VIEW public.event_kitchen_allergy_alerts
WITH (security_invoker = true)
AS
SELECT
  p.org_id,
  p.event_id,
  p.arrival_date AS date,
  COALESCE(
    array_agg(DISTINCT restriction.value ORDER BY restriction.value)
      FILTER (WHERE restriction.value IS NOT NULL AND btrim(restriction.value) <> '' AND restriction.value <> 'none'),
    ARRAY[]::text[]
  ) AS dietary_restrictions,
  count(DISTINCT p.profile_id) FILTER (WHERE profile.has_epipen = true) AS epipen_count,
  count(DISTINCT p.profile_id)
    FILTER (WHERE restriction.value IS NOT NULL AND btrim(restriction.value) <> '' AND restriction.value <> 'none')
    AS total_with_restrictions
FROM public.event_participations p
JOIN public.profiles profile ON profile.org_id = p.org_id AND profile.id = p.profile_id
LEFT JOIN LATERAL unnest(p.dietary_restrictions) AS restriction(value) ON true
WHERE p.event_id IS NOT NULL
  AND p.status = 'confirmed'
  AND p.attendance_response = 'attending'
  AND p.arrival_date IS NOT NULL
  AND (profile.has_epipen = true OR (
    restriction.value IS NOT NULL AND btrim(restriction.value) <> '' AND restriction.value <> 'none'
  ))
GROUP BY p.org_id, p.event_id, p.arrival_date;

CREATE VIEW public.event_tshirt_size_totals
WITH (security_invoker = true)
AS
SELECT
  p.org_id,
  p.event_id,
  COALESCE(profile.tshirt_size, 'Not specified'::text) AS size,
  count(*) AS count
FROM public.event_participations p
JOIN public.profiles profile ON profile.org_id = p.org_id AND profile.id = p.profile_id
WHERE p.event_id IS NOT NULL
  AND p.status = 'confirmed'
  AND p.attendance_response = 'attending'
GROUP BY p.org_id, p.event_id, COALESCE(profile.tshirt_size, 'Not specified'::text);

REVOKE ALL ON public.event_rv_amperage_totals, public.event_shelter_type_distribution,
  public.event_kitchen_allergy_alerts, public.event_tshirt_size_totals
  FROM PUBLIC, anon, authenticated, rls_client;
GRANT SELECT ON public.event_rv_amperage_totals, public.event_shelter_type_distribution,
  public.event_kitchen_allergy_alerts, public.event_tshirt_size_totals TO service_role;

COMMENT ON VIEW public.event_rv_amperage_totals IS
  'Event-scoped RV power totals for explicitly selected event shelters.';
COMMENT ON VIEW public.event_shelter_type_distribution IS
  'Event-scoped shelter counts, capacity, and confirmed occupants.';
COMMENT ON VIEW public.event_kitchen_allergy_alerts IS
  'Event-scoped dietary and EpiPen alerts for confirmed attending participants with an arrival date.';
COMMENT ON VIEW public.event_tshirt_size_totals IS
  'Event-scoped shirt counts for confirmed attending participants; sizes remain profile attributes.';
