-- PLA-942: stop hardcoding burn dates in the headcount / eligibility views.
-- The old views used make_date(year, 8, 25) / (year, 9, 1), a literal '2026-08-25', and an
-- Aug 20–Sep 8 window keyed off CURRENT_DATE — wrong for 2026 (real burn Aug 30–Sep 7) and for
-- any non-current year. Derive the event (burn) bounds from the org's `event` important_dates,
-- falling back to a Labor-Day-computed burn week, and key every view off the org's active camp
-- year instead of the server clock.
set lock_timeout = '2s';
set statement_timeout = '60s';

-- Default burn week for a year: the Sunday ~8 days before Labor Day (first Monday of September)
-- through Labor Day. Used when an org hasn't set its own event important_dates.
CREATE OR REPLACE FUNCTION public.default_event_bounds(p_year integer)
RETURNS TABLE(event_start date, event_end date)
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = ''
AS $$
  SELECT labor_day - 8, labor_day
  FROM (
    SELECT make_date(p_year, 9, 1)
         + ((1 - extract(dow from make_date(p_year, 9, 1))::int + 7) % 7) AS labor_day
  ) t;
$$;

-- Event (burn) bounds for an org + year: min(date) / max(end_date, date) over `event`
-- important_dates (honoring multi-day end_date), falling back to default_event_bounds.
CREATE OR REPLACE FUNCTION public.org_event_bounds(p_org_id uuid, p_year integer)
RETURNS TABLE(event_start date, event_end date)
LANGUAGE sql
STABLE
PARALLEL SAFE
SET search_path = ''
AS $$
  SELECT
    coalesce(min(id.date), def.event_start),
    coalesce(max(coalesce(id.end_date, id.date)), def.event_end)
  FROM public.default_event_bounds(p_year) def
  LEFT JOIN public.important_dates id
    ON id.org_id = p_org_id AND id.year = p_year AND id.category = 'event'
  GROUP BY def.event_start, def.event_end;
$$;

-- Server-only: these views are queried via dbAdmin (service_role). Don't let anon/authenticated
-- call the functions directly (they'd be able to probe arbitrary org_id/year).
REVOKE ALL ON FUNCTION public.default_event_bounds(integer) FROM public;
REVOKE ALL ON FUNCTION public.org_event_bounds(uuid, integer) FROM public;
GRANT EXECUTE ON FUNCTION public.default_event_bounds(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.org_event_bounds(uuid, integer) TO service_role;

-- Build-week headcount: arrival before the event start counts as build week.
CREATE OR REPLACE VIEW public.build_week_headcount AS
  SELECT cy.org_id,
    count(DISTINCT p.id) AS sap_count,
    count(DISTINCT CASE WHEN cy.is_build_week = true THEN p.id ELSE NULL::uuid END) AS confirmed_build_week,
    count(DISTINCT CASE WHEN cy.build_arrival_date IS NOT NULL THEN p.id ELSE NULL::uuid END) AS has_build_arrival
  FROM profiles p
    JOIN member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id
    JOIN camp_years active_cy ON active_cy.org_id = cy.org_id AND active_cy.status = 'active'::text AND cy.year = active_cy.year
    CROSS JOIN LATERAL public.org_event_bounds(cy.org_id, active_cy.year) eb
  WHERE is_camp_headcount_profile_role(p.role)
    AND (cy.is_build_week = true OR cy.arrival_date < eb.event_start)
  GROUP BY cy.org_id
  ORDER BY cy.org_id;

-- Strike-crew headcount: departure after the event end counts as strike crew.
CREATE OR REPLACE VIEW public.strike_crew_headcount AS
  SELECT cy.org_id,
    count(DISTINCT p.id) AS strike_crew_count
  FROM profiles p
    JOIN member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id
    JOIN camp_years active_cy ON active_cy.org_id = cy.org_id AND active_cy.status = 'active'::text AND cy.year = active_cy.year
    CROSS JOIN LATERAL public.org_event_bounds(cy.org_id, active_cy.year) eb
  WHERE is_camp_headcount_profile_role(p.role)
    AND (cy.is_strike = true OR cy.departure_date > eb.event_end)
  GROUP BY cy.org_id
  ORDER BY cy.org_id;

-- Daily census: per-org day series spanning build (event_start - 5) through strike (event_end + 7),
-- for the org's active camp year, narrowed by each member's arrival/departure.
CREATE OR REPLACE VIEW public.daily_headcount AS
  SELECT p.org_id,
    d.date_value,
    count(DISTINCT p.id) AS total_present,
    count(DISTINCT CASE WHEN 'vegan'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS vegans,
    count(DISTINCT CASE WHEN 'vegetarian'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS vegetarians,
    count(DISTINCT CASE WHEN 'gluten-free'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS gluten_free,
    count(DISTINCT CASE WHEN 'dairy-free'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS dairy_free,
    count(DISTINCT CASE WHEN 'nut-allergy'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS nut_allergies
  FROM profiles p
    JOIN member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id
    JOIN camp_years active_cy ON active_cy.org_id = p.org_id AND active_cy.status = 'active'::text AND cy.year = active_cy.year
    CROSS JOIN LATERAL public.org_event_bounds(p.org_id, active_cy.year) eb
    CROSS JOIN LATERAL (
      SELECT generate_series((eb.event_start - 5)::timestamp, (eb.event_end + 7)::timestamp, '1 day'::interval)::date AS date_value
    ) d
  WHERE is_camp_headcount_profile_role(p.role)
    AND (cy.arrival_date IS NULL OR cy.arrival_date <= d.date_value)
    AND (cy.departure_date IS NULL OR cy.departure_date >= d.date_value)
  GROUP BY p.org_id, d.date_value
  ORDER BY p.org_id, d.date_value;

-- Shift eligibility: build-week shifts are those before the org's event start, keyed to the
-- org's active camp year (no more literal 2026 / CURRENT_DATE).
CREATE OR REPLACE VIEW public.user_shift_eligibility AS
  SELECT p.id AS user_id,
    s.id AS shift_id,
    s.shift_date,
    CASE
      WHEN cy.arrival_date IS NULL OR cy.departure_date IS NULL THEN false
      WHEN s.shift_date >= cy.arrival_date AND s.shift_date <= cy.departure_date THEN true
      ELSE false
    END AS is_eligible,
    CASE
      WHEN cy.is_build_week = true AND s.shift_date < eb.event_start THEN true
      ELSE false
    END AS is_build_week_shift
  FROM profiles p
    JOIN member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id
    JOIN camp_years active_cy ON active_cy.org_id = p.org_id AND active_cy.status = 'active'::text AND cy.year = active_cy.year
    CROSS JOIN LATERAL public.org_event_bounds(p.org_id, active_cy.year) eb
    JOIN shifts s ON s.org_id = p.org_id AND s.year = active_cy.year
  WHERE p.status = 'active'::text;
