-- Legacy signups can retain a NULL event_id after their parent shift is moved to an event.
-- Use the scoped parent shift as the canonical event association in both seat projections.
SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE OR REPLACE VIEW public.event_shift_details
WITH (security_invoker = true)
AS
SELECT
  s.org_id,
  s.event_id,
  s.id,
  s.shift_date,
  s.start_time,
  s.end_time,
  s.max_slots,
  s.required_workers,
  s.notes,
  s.year,
  s.is_published,
  st.id AS shift_type_id,
  st.name AS shift_type_name,
  st.description AS shift_type_description,
  st.duration_hours,
  count(ss.id) FILTER (WHERE ss.canceled_at IS NULL AND ss.waitlisted_at IS NULL) AS current_signups,
  CASE
    WHEN s.max_slots IS NULL THEN NULL::bigint
    ELSE greatest(s.max_slots - count(ss.id) FILTER (WHERE ss.canceled_at IS NULL AND ss.waitlisted_at IS NULL), 0)
  END AS available_slots
FROM public.shifts s
JOIN public.events e ON e.org_id = s.org_id AND e.id = s.event_id
JOIN public.shift_types st ON st.org_id = s.org_id AND st.id = s.shift_type_id
LEFT JOIN public.shift_signups ss
  ON ss.org_id = s.org_id AND ss.shift_id = s.id AND (ss.event_id = s.event_id OR ss.event_id IS NULL)
WHERE s.event_id IS NOT NULL
GROUP BY s.org_id, s.event_id, s.id, st.id;

CREATE OR REPLACE VIEW public.event_shift_coverage_summary
WITH (security_invoker = true)
AS
WITH shift_occupancy AS (
  SELECT
    s.org_id,
    s.event_id,
    s.id AS shift_id,
    s.is_published,
    s.max_slots,
    count(ss.id) FILTER (WHERE ss.canceled_at IS NULL AND ss.waitlisted_at IS NULL) AS filled_slots,
    count(ss.id) FILTER (WHERE ss.canceled_at IS NULL AND ss.waitlisted_at IS NOT NULL) AS waitlisted_signups
  FROM public.shifts s
  LEFT JOIN public.shift_signups ss
    ON ss.org_id = s.org_id AND ss.shift_id = s.id AND (ss.event_id = s.event_id OR ss.event_id IS NULL)
  WHERE s.event_id IS NOT NULL
  GROUP BY s.org_id, s.event_id, s.id, s.is_published, s.max_slots
)
SELECT
  e.org_id,
  e.id AS event_id,
  count(o.shift_id) AS scheduled_shifts,
  count(o.shift_id) FILTER (WHERE o.is_published = true) AS published_shifts,
  COALESCE(sum(o.filled_slots), 0) AS filled_slots,
  COALESCE(sum(o.max_slots), 0) AS capacity_slots,
  COALESCE(sum(greatest(o.max_slots - o.filled_slots, 0)), 0) AS open_slots,
  count(o.shift_id) FILTER (WHERE o.max_slots IS NULL) AS unlimited_shifts,
  COALESCE(sum(o.waitlisted_signups), 0) AS waitlisted_signups
FROM public.events e
LEFT JOIN shift_occupancy o ON o.org_id = e.org_id AND o.event_id = e.id
GROUP BY e.org_id, e.id;

COMMENT ON VIEW public.event_shift_details IS
  'Shift schedule for explicitly selected canonical events; legacy null-event signups are associated through their event-owned parent shift.';
COMMENT ON VIEW public.event_shift_coverage_summary IS
  'Admin-readable per-event shift capacity; excludes canceled and waitlisted signups from filled slots, associates legacy null-event signups through event-owned parent shifts, and includes events without shifts.';

REVOKE ALL ON public.event_shift_details FROM anon, authenticated, rls_client;
GRANT SELECT ON public.event_shift_details TO service_role;
REVOKE ALL ON public.event_shift_coverage_summary FROM anon, authenticated;
GRANT SELECT ON public.event_shift_coverage_summary TO authenticated, service_role;
