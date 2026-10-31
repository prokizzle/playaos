-- Event-scoped participation counts for admin reporting.
-- The event join retains zero-count events; no active-year or date-based selection is made.
SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE VIEW public.event_participation_summary
WITH (security_invoker = true)
AS
SELECT
  e.org_id,
  e.id AS event_id,
  count(p.id) FILTER (WHERE p.status = 'confirmed') AS confirmed_participants,
  count(p.id) FILTER (WHERE p.status = 'confirmed' AND p.attendance_response = 'attending') AS attending_participants,
  count(p.id) FILTER (WHERE p.status = 'confirmed' AND (p.attendance_response IS NULL OR p.attendance_response = 'undecided')) AS awaiting_attendance_response,
  count(p.id) FILTER (WHERE p.status = 'confirmed' AND p.attendance_response = 'not_attending') AS not_attending_participants,
  count(p.id) FILTER (WHERE p.status = 'waitlisted') AS waitlisted_participants,
  count(p.id) FILTER (WHERE p.status = 'pending') AS pending_participants,
  count(p.id) FILTER (WHERE p.status = 'legacy_unknown') AS legacy_unknown_participants,
  count(p.id) FILTER (WHERE p.status = 'confirmed' AND cp.is_build_crew = true) AS confirmed_build_crew,
  count(p.id) FILTER (WHERE p.status = 'confirmed' AND cp.is_strike_crew = true) AS confirmed_strike_crew
FROM public.events e
LEFT JOIN public.event_participations p ON p.org_id = e.org_id AND p.event_id = e.id
LEFT JOIN public.camp_participation_details cp
  ON cp.org_id = p.org_id AND cp.event_id = p.event_id AND cp.participation_id = p.id
GROUP BY e.org_id, e.id;

COMMENT ON VIEW public.event_participation_summary IS
  'Explicit per-event registration and attendance counts. Includes zero-count events and never selects by active year.';

REVOKE ALL ON public.event_participation_summary FROM anon, authenticated;
GRANT SELECT ON public.event_participation_summary TO authenticated, service_role;
