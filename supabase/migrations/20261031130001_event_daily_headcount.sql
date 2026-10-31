-- Event-keyed daily attendance projections replace annual operational identity at cutover.
SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE VIEW public.event_daily_headcount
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
  count(p.id) FILTER (WHERE 'vegan' = ANY (p.dietary_restrictions)) AS vegans,
  count(p.id) FILTER (WHERE 'vegetarian' = ANY (p.dietary_restrictions)) AS vegetarians,
  count(p.id) FILTER (WHERE 'gluten_free' = ANY (p.dietary_restrictions)) AS gluten_free,
  count(p.id) FILTER (WHERE 'dairy_free' = ANY (p.dietary_restrictions)) AS dairy_free,
  count(p.id) FILTER (WHERE 'nut_allergy' = ANY (p.dietary_restrictions)) AS nut_allergies,
  count(p.id) FILTER (
    WHERE EXISTS (
      SELECT 1
      FROM unnest(COALESCE(p.dietary_restrictions, ARRAY[]::text[])) restriction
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
LEFT JOIN event_attendee_totals t ON t.org_id = d.org_id AND t.event_id = d.event_id
GROUP BY d.org_id, d.event_id, d.date_value, t.known_attendees, t.unknown_attendees, d.window_start, d.window_days;

COMMENT ON VIEW public.event_daily_headcount IS
  'Event-scoped daily confirmed attendance and dietary counts; date bounds include configured phases and no active year is inferred.';

REVOKE ALL ON public.event_daily_headcount FROM anon, authenticated;
GRANT SELECT ON public.event_daily_headcount TO authenticated, service_role;
