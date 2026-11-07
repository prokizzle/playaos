-- playa-0i3qp.11.2.28: event dietary counts fall back to the member's profile answer.
--
-- event_daily_headcount and event_kitchen_allergy_alerts counted only
-- event_participations.dietary_restrictions. That column is NULL for camp events: the camp-year
-- backfill does not set it and onboarding writes profiles.dietary_restrictions. Every vegan,
-- gluten-free and allergy count read 0 for those events. Both views now use the rule already
-- established in packages/portal-data/src/gates/bulk.ts: the event answer wins, and the profile
-- answer is the fallback until the member answers for this event. An empty event answer
-- ('{}') is an answer and still wins.
--
-- CREATE OR REPLACE keeps each view's columns, owner, grants and comment, and
-- event_logistics_report_projections' dependency on event_daily_headcount. security_invoker is
-- restated because the WITH clause replaces the view's options. Grants are restated to match
-- 20261031130001, 20261101080000 and 20261103120000.
SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE OR REPLACE VIEW public.event_daily_headcount
WITH (security_invoker = true)
AS
WITH event_windows AS (
  SELECT
    e.org_id,
    e.id AS event_id,
    least(e.start_date, min(ep.start_date)) AS window_start,
    greatest(e.end_date, max(ep.end_date)) AS window_end
  FROM public.events e
  LEFT JOIN public.event_phases ep ON ep.org_id = e.org_id AND ep.event_id = e.id
  GROUP BY e.org_id, e.id, e.start_date, e.end_date
),
event_attendee_totals AS (
  SELECT
    p.org_id,
    p.event_id,
    count(p.id) FILTER (WHERE p.arrival_date IS NOT NULL AND p.departure_date IS NOT NULL) AS known_attendees,
    count(p.id) FILTER (WHERE p.arrival_date IS NULL OR p.departure_date IS NULL) AS unknown_attendees
  FROM public.event_participations p
  WHERE p.status = 'confirmed' AND p.attendance_response = 'attending'
  GROUP BY p.org_id, p.event_id
),
event_days AS (
  SELECT
    w.org_id,
    w.event_id,
    w.window_start,
    (w.window_end - w.window_start + 1)::bigint AS window_days,
    generate_series(w.window_start::timestamp, w.window_end::timestamp, interval '1 day')::date AS date_value
  FROM event_windows w
  WHERE w.window_start IS NOT NULL AND w.window_end IS NOT NULL
)
SELECT
  d.org_id,
  d.event_id,
  d.date_value,
  count(p.id) AS total_present,
  count(p.id) FILTER (WHERE 'vegan' = ANY (diet.restrictions)) AS vegans,
  count(p.id) FILTER (WHERE 'vegetarian' = ANY (diet.restrictions)) AS vegetarians,
  count(p.id) FILTER (WHERE 'gluten_free' = ANY (diet.restrictions)) AS gluten_free,
  count(p.id) FILTER (WHERE 'dairy_free' = ANY (diet.restrictions)) AS dairy_free,
  count(p.id) FILTER (WHERE 'nut_allergy' = ANY (diet.restrictions)) AS nut_allergies,
  count(p.id) FILTER (
    WHERE EXISTS (
      SELECT 1
      FROM unnest(COALESCE(diet.restrictions, ARRAY[]::text[])) restriction
      WHERE restriction NOT IN ('none', 'vegan', 'vegetarian', 'gluten_free', 'dairy_free', 'nut_allergy')
    )
  ) AS other_restrictions,
  COALESCE(t.unknown_attendees, 0) AS unknown_dates,
  count(p.id) + CASE
    WHEN COALESCE(t.known_attendees, 0) > 0 THEN COALESCE(
      round(count(p.id)::numeric / NULLIF(t.known_attendees, 0) * t.unknown_attendees),
      0
    )::bigint
    ELSE COALESCE(
      floor(COALESCE(t.unknown_attendees, 0)::numeric / NULLIF(d.window_days, 0)),
      0
    )::bigint + CASE
      WHEN (d.date_value - d.window_start) < COALESCE(
        mod(COALESCE(t.unknown_attendees, 0), NULLIF(d.window_days, 0)),
        0
      ) THEN 1
      ELSE 0
    END
  END AS projected_present
FROM event_days d
LEFT JOIN public.event_participations p
  ON p.org_id = d.org_id
  AND p.event_id = d.event_id
  AND p.status = 'confirmed'
  AND p.attendance_response = 'attending'
  AND p.arrival_date IS NOT NULL
  AND p.departure_date IS NOT NULL
  AND p.arrival_date <= d.date_value
  AND p.departure_date >= d.date_value
LEFT JOIN public.profiles pr ON pr.org_id = p.org_id AND pr.id = p.profile_id
LEFT JOIN LATERAL (
  SELECT COALESCE(p.dietary_restrictions, pr.dietary_restrictions) AS restrictions
) diet ON true
LEFT JOIN event_attendee_totals t ON t.org_id = d.org_id AND t.event_id = d.event_id
GROUP BY d.org_id, d.event_id, d.date_value, t.known_attendees, t.unknown_attendees, d.window_start, d.window_days;;

CREATE OR REPLACE VIEW public.event_kitchen_allergy_alerts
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
LEFT JOIN LATERAL unnest(COALESCE(p.dietary_restrictions, profile.dietary_restrictions)) AS restriction(value) ON true
WHERE p.event_id IS NOT NULL
  AND p.status = 'confirmed'
  AND p.attendance_response = 'attending'
  AND p.arrival_date IS NOT NULL
  AND (profile.has_epipen = true OR (
    restriction.value IS NOT NULL AND btrim(restriction.value) <> '' AND restriction.value <> 'none'
  ))
GROUP BY p.org_id, p.event_id, p.arrival_date;

REVOKE ALL ON public.event_daily_headcount FROM PUBLIC, anon, authenticated, rls_client;
GRANT SELECT ON public.event_daily_headcount TO authenticated, service_role;

REVOKE ALL ON public.event_kitchen_allergy_alerts FROM PUBLIC, anon, authenticated, rls_client;
GRANT SELECT ON public.event_kitchen_allergy_alerts TO service_role;

COMMENT ON VIEW public.event_daily_headcount IS
  'Event-scoped daily confirmed attendance and dietary counts; dietary answers fall back to the profile until the member answers for the event; date bounds include configured phases and no active year is inferred.';
COMMENT ON VIEW public.event_kitchen_allergy_alerts IS
  'Event-scoped dietary and EpiPen alerts for confirmed attending participants with an arrival date; dietary answers fall back to the profile until the member answers for the event.';
