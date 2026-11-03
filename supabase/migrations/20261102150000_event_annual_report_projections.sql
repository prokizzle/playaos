-- Event-keyed replacements for the remaining annual report views (playa-0i3qp.11.1.5).
-- The legacy views stay in place for their current consumers; none of these projections infers an event
-- from a calendar year, CURRENT_DATE or the organization's active camp year.
SET lock_timeout = '2s';
SET statement_timeout = '20s';

-- Confirmed participants of one event who still need a ticket. Replaces ticket_gaps, which used
-- CURRENT_DATE and had no organization filter.
CREATE VIEW public.event_ticket_gaps
WITH (security_invoker = true)
AS
SELECT
  p.org_id,
  p.event_id,
  profile.id AS user_id,
  profile.name,
  profile.email,
  detail.ticket_status,
  profile.status AS member_status,
  p.status AS participation_status,
  p.attendance_response,
  app.status AS application_status
FROM public.event_participations p
JOIN public.profiles profile ON profile.org_id = p.org_id AND profile.id = p.profile_id
LEFT JOIN public.camp_participation_details detail
  ON detail.org_id = p.org_id AND detail.event_id = p.event_id AND detail.participation_id = p.id
LEFT JOIN public.applications app
  ON app.org_id = p.org_id AND app.event_id = p.event_id AND app.user_id = p.profile_id
WHERE p.status = 'confirmed'
  AND p.attendance_response IS DISTINCT FROM 'not_attending'
  AND (detail.ticket_status = 'need_ticket'::public.ticket_status OR detail.ticket_status IS NULL);

-- Per-participant dues owed and paid for one event. Refunded lines are excluded, matching
-- get_amount_paid and event_member_dues_status.
CREATE VIEW public.event_user_payment_breakdown
WITH (security_invoker = true)
AS
SELECT
  p.org_id,
  p.event_id,
  profile.id AS user_id,
  profile.name,
  profile.email,
  p.status AS participation_status,
  COALESCE(owed.base_dues_owed, 0::numeric) AS base_dues_owed,
  COALESCE(owed.addon_dues_owed, 0::numeric) AS addon_dues_owed,
  COALESCE(paid.base_dues_paid, 0::numeric) AS base_dues_paid,
  COALESCE(paid.rv_dues_paid, 0::numeric) AS rv_dues_paid,
  COALESCE(paid.donations_paid, 0::numeric) AS donations_paid
FROM public.event_participations p
JOIN public.profiles profile ON profile.org_id = p.org_id AND profile.id = p.profile_id
LEFT JOIN LATERAL (
  SELECT
    sum(ft.amount) FILTER (WHERE fa.fee_type = 'base') AS base_dues_owed,
    sum(ft.amount) FILTER (WHERE fa.fee_type = 'addon') AS addon_dues_owed
  FROM public.fee_assignments fa
  JOIN public.fee_tiers ft ON ft.org_id = fa.org_id AND ft.id = fa.fee_tier_id
  WHERE fa.org_id = p.org_id
    AND fa.event_id = p.event_id
    AND fa.user_id = p.profile_id
) owed ON true
LEFT JOIN LATERAL (
  SELECT
    sum(dp.total) FILTER (WHERE dp.dues_type = ANY (ARRAY['base_dues'::public.dues_type, 'standard_dues'::public.dues_type, 'supporter_dues'::public.dues_type, 'patron_dues'::public.dues_type])) AS base_dues_paid,
    sum(dp.total) FILTER (WHERE dp.dues_type = ANY (ARRAY['rv_30amp'::public.dues_type, 'rv_50amp'::public.dues_type]))
      AS rv_dues_paid,
    sum(dp.total) FILTER (WHERE dp.dues_type = 'donation'::public.dues_type) AS donations_paid
  FROM public.dues_payments dp
  JOIN public.payments pay ON pay.org_id = dp.org_id AND pay.id = dp.payment_id
  WHERE dp.org_id = p.org_id
    AND dp.event_id = p.event_id
    AND dp.user_id = p.profile_id
    AND pay.payment_status = 'succeeded'
    AND pay.refunded_at IS NULL
    AND dp.refunded = false
) paid ON true;

-- Per-participant balance and paid/partial/unpaid status for one event. The status thresholds mirror
-- get_payment_status, but owed and paid are computed from event-keyed rows instead of a year.
CREATE VIEW public.event_user_payment_status
WITH (security_invoker = true)
AS
SELECT
  p.org_id,
  p.event_id,
  profile.id AS user_id,
  profile.name,
  profile.email,
  p.status AS participation_status,
  amt.owed AS amount_owed,
  amt.paid AS amount_paid,
  COALESCE(amt.owed, 0::numeric) - amt.paid AS balance,
  CASE
    WHEN COALESCE(amt.owed, 0::numeric) = 0 AND amt.paid = 0 THEN 'unpaid'
    WHEN amt.paid >= COALESCE(amt.owed, 0::numeric) THEN 'paid'
    WHEN amt.paid > 0 THEN 'partial'
    ELSE 'unpaid'
  END AS payment_status
FROM public.event_participations p
JOIN public.profiles profile ON profile.org_id = p.org_id AND profile.id = p.profile_id
CROSS JOIN LATERAL (
  SELECT
    (
      SELECT sum(ft.amount)
      FROM public.fee_assignments fa
      JOIN public.fee_tiers ft ON ft.org_id = fa.org_id AND ft.id = fa.fee_tier_id
      WHERE fa.org_id = p.org_id AND fa.event_id = p.event_id AND fa.user_id = p.profile_id
    ) AS owed,
    (
      SELECT COALESCE(sum(dp.total), 0::numeric)
      FROM public.dues_payments dp
      JOIN public.payments pay ON pay.org_id = dp.org_id AND pay.id = dp.payment_id
      WHERE dp.org_id = p.org_id
        AND dp.event_id = p.event_id
        AND dp.user_id = p.profile_id
        AND pay.payment_status = 'succeeded'
        AND pay.refunded_at IS NULL
        AND dp.refunded = false
    ) AS paid
) amt;

-- Vehicle-pass capacity and assignments per event. Every event appears, with zero capacity when it has
-- no allocation. Replaces sap_summary, which joined by year only and had no organization filter.
CREATE VIEW public.event_sap_summary
WITH (security_invoker = true)
AS
SELECT
  e.org_id,
  e.id AS event_id,
  COALESCE(alloc.total_allocated, 0) AS total_allocated,
  count(sa.id) AS assigned_count,
  COALESCE(alloc.total_allocated, 0) - count(sa.id) AS remaining,
  COALESCE(
    jsonb_agg(
      jsonb_build_object('user_id', sa.user_id, 'name', profile.name, 'vehicle', sa.vehicle_description)
      ORDER BY profile.name, sa.user_id
    ) FILTER (WHERE sa.id IS NOT NULL),
    '[]'::jsonb
  ) AS assignments
FROM public.events e
LEFT JOIN public.sap_allocations alloc ON alloc.org_id = e.org_id AND alloc.event_id = e.id
LEFT JOIN public.sap_assignments sa ON sa.org_id = e.org_id AND sa.event_id = e.id
LEFT JOIN public.profiles profile ON profile.org_id = sa.org_id AND profile.id = sa.user_id
GROUP BY e.org_id, e.id, alloc.total_allocated;

-- Build-window headcount per event. A confirmed attending participant counts when flagged as build
-- crew or arriving before the event's own start date. Replaces build_week_headcount, which used the
-- org's active camp year and org_event_bounds(year).
CREATE VIEW public.event_build_week_headcount
WITH (security_invoker = true)
AS
SELECT
  e.org_id,
  e.id AS event_id,
  count(p.id) FILTER (WHERE detail.is_build_crew = true OR p.arrival_date < e.start_date) AS build_window_count,
  count(p.id) FILTER (WHERE detail.is_build_crew = true) AS confirmed_build_crew,
  count(p.id) FILTER (
    WHERE (detail.is_build_crew = true OR p.arrival_date < e.start_date) AND detail.build_arrival_date IS NOT NULL
  ) AS has_build_arrival
FROM public.events e
LEFT JOIN public.event_participations p
  ON p.org_id = e.org_id AND p.event_id = e.id
  AND p.status = 'confirmed' AND p.attendance_response = 'attending'
LEFT JOIN public.camp_participation_details detail
  ON detail.org_id = p.org_id AND detail.event_id = p.event_id AND detail.participation_id = p.id
GROUP BY e.org_id, e.id;

-- Strike-window headcount per event: confirmed attending participants flagged as strike crew or
-- departing after the event's own end date. Replaces strike_crew_headcount.
CREATE VIEW public.event_strike_crew_headcount
WITH (security_invoker = true)
AS
SELECT
  e.org_id,
  e.id AS event_id,
  count(p.id) FILTER (WHERE detail.is_strike_crew = true OR p.departure_date > e.end_date) AS strike_crew_count
FROM public.events e
LEFT JOIN public.event_participations p
  ON p.org_id = e.org_id AND p.event_id = e.id
  AND p.status = 'confirmed' AND p.attendance_response = 'attending'
LEFT JOIN public.camp_participation_details detail
  ON detail.org_id = p.org_id AND detail.event_id = p.event_id AND detail.participation_id = p.id
GROUP BY e.org_id, e.id;

-- Contact, ticket and finance data are read only through authorized server-side helpers.
REVOKE ALL ON public.event_ticket_gaps, public.event_user_payment_breakdown, public.event_user_payment_status,
  public.event_sap_summary, public.event_build_week_headcount, public.event_strike_crew_headcount
  FROM PUBLIC, anon, authenticated, rls_client;
GRANT SELECT ON public.event_ticket_gaps, public.event_user_payment_breakdown, public.event_user_payment_status,
  public.event_sap_summary, public.event_build_week_headcount, public.event_strike_crew_headcount
  TO service_role;

COMMENT ON VIEW public.event_ticket_gaps IS
  'Confirmed participants of one event, not declined, whose camp ticket is still needed or unknown.';
COMMENT ON VIEW public.event_user_payment_breakdown IS
  'Per-participant event dues owed and paid by type; refunded lines excluded.';
COMMENT ON VIEW public.event_user_payment_status IS
  'Per-participant event balance and paid/partial/unpaid status from event-keyed fee and dues rows.';
COMMENT ON VIEW public.event_sap_summary IS
  'Event vehicle-pass capacity, assignment count and assignees; zero capacity when unallocated.';
COMMENT ON VIEW public.event_build_week_headcount IS
  'Confirmed attending participants in the event build window: build crew or arriving before the event start.';
COMMENT ON VIEW public.event_strike_crew_headcount IS
  'Confirmed attending participants in the event strike window: strike crew or departing after the event end.';
