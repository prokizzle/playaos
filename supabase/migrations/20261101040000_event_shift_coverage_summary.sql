-- Event-keyed shift capacity for organizer reporting.
-- Excludes canceled and waitlisted signups from filled slots and retains empty events.
SET lock_timeout = '2s';
SET statement_timeout = '20s';

-- Browser JWTs do not carry org_id; allow organizers to read their shifts by sub-backed membership.
CREATE POLICY shifts_select_admin ON public.shifts
  FOR SELECT TO authenticated
  USING (public.current_is_org_admin(org_id));

CREATE VIEW public.event_shift_coverage_summary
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
    ON ss.org_id = s.org_id AND ss.event_id = s.event_id AND ss.shift_id = s.id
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

COMMENT ON VIEW public.event_shift_coverage_summary IS
  'Admin-readable per-event shift capacity; excludes canceled and waitlisted signups from filled slots and includes events without shifts.';

REVOKE ALL ON public.event_shift_coverage_summary FROM anon, authenticated;
GRANT SELECT ON public.event_shift_coverage_summary TO authenticated, service_role;
