-- Event shift details and legacy annual views are separated by canonical event identity.
SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE OR REPLACE VIEW public.shift_details AS
SELECT
  s.id,
  s.shift_date,
  s.start_time,
  s.end_time,
  s.max_slots,
  s.notes,
  s.year,
  st.id AS shift_type_id,
  st.name AS shift_type_name,
  st.description AS shift_type_description,
  st.duration_hours,
  count(ss.id) FILTER (WHERE ss.status <> 'cancelled'::text) AS current_signups,
  s.max_slots - count(ss.id) FILTER (WHERE ss.status <> 'cancelled'::text) AS available_slots
FROM public.shifts s
JOIN public.shift_types st ON st.org_id = s.org_id AND st.id = s.shift_type_id
LEFT JOIN public.shift_signups ss ON ss.org_id = s.org_id AND ss.shift_id = s.id
WHERE s.event_id IS NULL
GROUP BY s.id, st.id;

-- Preserve security_invoker so authenticated clients evaluate the underlying table RLS policies.
CREATE OR REPLACE VIEW public.shift_eligibility_pool WITH (security_invoker = true) AS
SELECT
  s.id AS shift_id,
  s.shift_date,
  st.name AS shift_type,
  p.id AS profile_id,
  p.name AS member_name,
  CASE
    WHEN cy.arrival_date IS NULL OR cy.departure_date IS NULL THEN false
    WHEN s.shift_date BETWEEN cy.arrival_date AND cy.departure_date THEN true
    ELSE false
  END AS is_eligible
FROM public.profiles p
JOIN public.member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id
JOIN public.camp_years active_cy
  ON active_cy.org_id = p.org_id AND active_cy.status = 'active'::text AND cy.year = active_cy.year
JOIN public.shifts s
  ON s.org_id = p.org_id AND s.year = active_cy.year AND s.event_id IS NULL
JOIN public.shift_types st ON st.org_id = s.org_id AND st.id = s.shift_type_id
WHERE p.role = ANY (ARRAY['member'::text, 'admin'::text])
ORDER BY s.shift_date, st.name, p.name;

CREATE OR REPLACE VIEW public.user_shift_eligibility AS
SELECT
  p.id AS user_id,
  s.id AS shift_id,
  s.shift_date,
  CASE
    WHEN cy.arrival_date IS NULL OR cy.departure_date IS NULL THEN false
    WHEN s.shift_date BETWEEN cy.arrival_date AND cy.departure_date THEN true
    ELSE false
  END AS is_eligible,
  CASE WHEN cy.is_build_week = true AND s.shift_date < eb.event_start THEN true ELSE false END AS is_build_week_shift
FROM public.profiles p
JOIN public.member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id
JOIN public.camp_years active_cy
  ON active_cy.org_id = p.org_id AND active_cy.status = 'active'::text AND cy.year = active_cy.year
CROSS JOIN LATERAL public.org_event_bounds(p.org_id, active_cy.year) eb
JOIN public.shifts s
  ON s.org_id = p.org_id AND s.year = active_cy.year AND s.event_id IS NULL
WHERE p.status = 'active'::text;

CREATE OR REPLACE VIEW public.shift_gap_members WITH (security_invoker = true) AS
SELECT
  p.id AS user_id,
  p.name,
  p.email,
  p.phone,
  cy.arrival_date,
  cy.departure_date,
  cy.departure_date - cy.arrival_date AS days_attending,
  sc.shift_count
FROM public.profiles p
JOIN public.member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id
JOIN public.camp_years active_cy
  ON active_cy.org_id = cy.org_id AND active_cy.status = 'active'::text AND cy.year = active_cy.year
CROSS JOIN LATERAL (
  SELECT count(*) AS shift_count
  FROM public.shift_signups ss
  JOIN public.shifts sh
    ON sh.id = ss.shift_id AND sh.org_id = p.org_id AND sh.year = active_cy.year AND sh.event_id IS NULL
  WHERE ss.user_id = p.id AND ss.org_id = p.org_id AND ss.event_id IS NULL AND ss.canceled_at IS NULL
) sc
WHERE p.role = ANY (ARRAY['member'::text, 'admin'::text])
  AND p.status = 'active'::text
  AND cy.arrival_date IS NOT NULL
  AND cy.departure_date IS NOT NULL
  AND sc.shift_count = 0
ORDER BY p.name;

CREATE VIEW public.event_shift_details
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
  ON ss.org_id = s.org_id AND ss.event_id = s.event_id AND ss.shift_id = s.id
WHERE s.event_id IS NOT NULL
GROUP BY s.org_id, s.event_id, s.id, st.id;

COMMENT ON VIEW public.event_shift_details IS
  'Shift schedule for explicitly selected canonical events; event-owned shifts are excluded from annual compatibility views.';

REVOKE ALL ON public.event_shift_details FROM anon, authenticated, rls_client;
GRANT SELECT ON public.event_shift_details TO service_role;
