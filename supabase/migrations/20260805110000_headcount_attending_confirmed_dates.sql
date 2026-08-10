-- Count only attending members with known travel dates inside their stay.
-- The previous daily_headcount predicate treated NULL arrival/departure as "present every day":
--   (arrival IS NULL OR arrival <= d) AND (departure IS NULL OR departure >= d)
-- which every date-less row satisfies on every day of camp, inflating meal headcounts and kitchen
-- ingredient projections. Align build/strike/tshirt aggregates with attending-only population
-- (parity with waffles-admin #572 / migration 00293).

set lock_timeout = '2s';
set statement_timeout = '60s';

-- Include super_admin so meal aggregates match portal roster queries that
-- already count member + admin + super_admin (headcount day page, unsure-dates).
CREATE OR REPLACE FUNCTION public.is_camp_headcount_profile_role(role text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $function$
  SELECT role = ANY (ARRAY['member'::text, 'admin'::text, 'super_admin'::text]);
$function$;

DROP VIEW IF EXISTS public.kitchen_ingredient_needs;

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
    AND cy.attendance_response = 'attending'::text
    AND cy.arrival_date IS NOT NULL
    AND cy.departure_date IS NOT NULL
    AND cy.arrival_date <= d.date_value
    AND cy.departure_date >= d.date_value
  GROUP BY p.org_id, d.date_value
  ORDER BY p.org_id, d.date_value;

-- Key menu rows off the org's active camp year (not server CURRENT_DATE) so
-- off-season or multi-year orgs join to the same daily_headcount dates.
CREATE VIEW public.kitchen_ingredient_needs AS
  SELECT
    m.org_id,
    m.name AS menu_item,
    m.meal_type,
    m.date,
    h.total_present AS headcount,
    m.per_capita_quantity,
    ceiling(h.total_present::numeric * COALESCE(m.per_capita_quantity, 1::numeric)) AS quantity_needed,
    m.description
  FROM public.menu_items m
  JOIN public.camp_years active_cy
    ON active_cy.org_id = m.org_id AND active_cy.status = 'active'::text
  LEFT JOIN public.daily_headcount h ON h.date_value = m.date AND h.org_id = m.org_id
  WHERE m.year = active_cy.year
  ORDER BY m.org_id, m.date, m.meal_type;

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
    AND cy.attendance_response = 'attending'::text
    AND (cy.is_build_week = true OR cy.arrival_date < eb.event_start)
  GROUP BY cy.org_id
  ORDER BY cy.org_id;

CREATE OR REPLACE VIEW public.strike_crew_headcount AS
  SELECT cy.org_id,
    count(DISTINCT p.id) AS strike_crew_count
  FROM profiles p
    JOIN member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id
    JOIN camp_years active_cy ON active_cy.org_id = cy.org_id AND active_cy.status = 'active'::text AND cy.year = active_cy.year
    CROSS JOIN LATERAL public.org_event_bounds(cy.org_id, active_cy.year) eb
  WHERE is_camp_headcount_profile_role(p.role)
    AND cy.attendance_response = 'attending'::text
    AND (cy.is_strike = true OR cy.departure_date > eb.event_end)
  GROUP BY cy.org_id
  ORDER BY cy.org_id;

CREATE OR REPLACE VIEW public.tshirt_size_totals AS
  SELECT org_id,
    size_label AS size,
    count(*) AS count
  FROM (
    SELECT cy.org_id,
      COALESCE(p.tshirt_size, 'Not specified'::text) AS size_label
    FROM profiles p
      JOIN member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id
      JOIN camp_years active_cy ON active_cy.org_id = cy.org_id AND active_cy.status = 'active'::text AND cy.year = active_cy.year
    WHERE is_camp_headcount_profile_role(p.role)
      AND cy.attendance_response = 'attending'::text
  ) sized
  GROUP BY org_id, size_label
  ORDER BY org_id, (min(
    CASE size_label
      WHEN 'XS'::text THEN 1
      WHEN 'S'::text THEN 2
      WHEN 'M'::text THEN 3
      WHEN 'L'::text THEN 4
      WHEN 'XL'::text THEN 5
      WHEN '2XL'::text THEN 6
      WHEN '3XL'::text THEN 7
      ELSE 8
    END));

GRANT SELECT ON TABLE public.kitchen_ingredient_needs TO service_role;
