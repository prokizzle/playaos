-- Canonical shift eligibility and staffing gaps use the selected event's participation dates.
SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE VIEW public.event_shift_eligibility_pool
WITH (security_invoker = true)
AS
SELECT
  e.org_id,
  e.id AS event_id,
  s.id AS shift_id,
  s.shift_date,
  st.name AS shift_type,
  p.id AS profile_id,
  p.name AS member_name,
  CASE
    WHEN ep.arrival_date IS NULL OR ep.departure_date IS NULL THEN false
    ELSE s.shift_date BETWEEN ep.arrival_date AND ep.departure_date
  END AS is_eligible
FROM public.events e
JOIN public.shifts s ON s.org_id = e.org_id AND s.event_id = e.id
JOIN public.shift_types st ON st.org_id = s.org_id AND st.id = s.shift_type_id
JOIN public.event_participations ep
  ON ep.org_id = e.org_id AND ep.event_id = e.id
  AND ep.status = 'confirmed' AND ep.attendance_response = 'attending'
JOIN public.profiles p
  ON p.org_id = ep.org_id AND p.id = ep.profile_id;

CREATE VIEW public.event_user_shift_eligibility
WITH (security_invoker = true)
AS
SELECT
  e.org_id,
  e.id AS event_id,
  ep.profile_id AS user_id,
  s.id AS shift_id,
  s.shift_date,
  CASE
    WHEN ep.arrival_date IS NULL OR ep.departure_date IS NULL THEN false
    ELSE s.shift_date BETWEEN ep.arrival_date AND ep.departure_date
  END AS is_eligible,
  CASE
    WHEN cp.is_build_crew = true AND s.shift_date < e.start_date THEN true
    ELSE false
  END AS is_build_week_shift
FROM public.events e
JOIN public.shifts s ON s.org_id = e.org_id AND s.event_id = e.id
JOIN public.event_participations ep
  ON ep.org_id = e.org_id AND ep.event_id = e.id
  AND ep.status = 'confirmed' AND ep.attendance_response = 'attending'
JOIN public.profiles p
  ON p.org_id = ep.org_id AND p.id = ep.profile_id
LEFT JOIN public.camp_participation_details cp
  ON cp.org_id = ep.org_id AND cp.event_id = ep.event_id AND cp.participation_id = ep.id;

CREATE VIEW public.event_shift_gap_members
WITH (security_invoker = true)
AS
SELECT
  e.org_id,
  e.id AS event_id,
  ep.profile_id AS user_id,
  p.name,
  p.email,
  p.phone,
  ep.arrival_date,
  ep.departure_date,
  ep.departure_date - ep.arrival_date + 1 AS days_attending,
  signup_totals.shift_count
FROM public.events e
JOIN public.event_participations ep
  ON ep.org_id = e.org_id AND ep.event_id = e.id
  AND ep.status = 'confirmed' AND ep.attendance_response = 'attending'
JOIN public.profiles p
  ON p.org_id = ep.org_id AND p.id = ep.profile_id
CROSS JOIN LATERAL (
  SELECT count(*) AS shift_count
  FROM public.shift_signups ss
  JOIN public.shifts s
    ON s.org_id = e.org_id AND s.event_id = e.id AND s.id = ss.shift_id
  WHERE ss.org_id = e.org_id AND (ss.event_id = e.id OR ss.event_id IS NULL) AND ss.user_id = ep.profile_id
    AND ss.canceled_at IS NULL AND ss.waitlisted_at IS NULL
) signup_totals
WHERE signup_totals.shift_count = 0;

COMMENT ON VIEW public.event_shift_eligibility_pool IS
  'Per-event shift eligibility for confirmed attending participants, using that participation''s arrival/departure dates.';
COMMENT ON VIEW public.event_user_shift_eligibility IS
  'Per-event user shift eligibility and camp build-crew setup shifts, without annual active-year inference.';
COMMENT ON VIEW public.event_shift_gap_members IS
  'Confirmed attending participants with no non-canceled, non-waitlisted signup for the selected event.';

REVOKE ALL ON public.event_shift_eligibility_pool FROM anon, authenticated, rls_client;
REVOKE ALL ON public.event_user_shift_eligibility FROM anon, authenticated, rls_client;
REVOKE ALL ON public.event_shift_gap_members FROM anon, authenticated, rls_client;
GRANT SELECT ON public.event_shift_eligibility_pool TO service_role;
GRANT SELECT ON public.event_user_shift_eligibility TO service_role;
GRANT SELECT ON public.event_shift_gap_members TO service_role;
