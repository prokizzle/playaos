-- PLA-1064: daily_headcount's dietary CASE WHEN clauses matched hyphenated keys
-- ('gluten-free', 'dairy-free', 'nut-allergy') but the member profile form
-- (profile-transforms.ts) writes underscored keys ('gluten_free', 'dairy_free',
-- 'nut_allergy') — those three columns have been 0 in production since the form
-- shipped. Also adds other_restrictions (non-blank profiles.other_allergies),
-- unknown_dates (attending members missing an arrival and/or departure date —
-- currently excluded from the census entirely rather than counted), and
-- projected_present
-- (confirmed total_present plus the unknown-dates population distributed by
-- the known population's own daily presence ratio). kitchen_ingredient_needs
-- now sizes quantity_needed off projected_present instead of total_present —
-- headcount stays total_present (confirmed-only census, unchanged label).
--
-- Both views use CREATE OR REPLACE (only adding trailing columns, never
-- removing/renaming one) rather than DROP+CREATE specifically so their
-- existing GRANTs are preserved automatically — daily_headcount still carries
-- a `GRANT ALL ... TO anon` from the original schema dump that this issue
-- deliberately does not touch (tracked separately, see PLA-1064 background).

set lock_timeout = '2s';
set statement_timeout = '60s';

CREATE OR REPLACE VIEW public.daily_headcount AS
WITH org_totals AS (
  SELECT p.org_id,
    count(DISTINCT p.id) FILTER (WHERE cy.arrival_date IS NOT NULL AND cy.departure_date IS NOT NULL) AS total_known,
    count(DISTINCT p.id) FILTER (WHERE cy.arrival_date IS NULL OR cy.departure_date IS NULL) AS unknown_dates
  FROM profiles p
    JOIN member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id
    JOIN camp_years active_cy ON active_cy.org_id = p.org_id AND active_cy.status = 'active'::text AND cy.year = active_cy.year
  WHERE is_camp_headcount_profile_role(p.role)
    AND cy.attendance_response = 'attending'::text
  GROUP BY p.org_id
)
SELECT p.org_id,
  d.date_value,
  count(DISTINCT p.id) AS total_present,
  count(DISTINCT CASE WHEN 'vegan'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS vegans,
  count(DISTINCT CASE WHEN 'vegetarian'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS vegetarians,
  count(DISTINCT CASE WHEN 'gluten_free'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS gluten_free,
  count(DISTINCT CASE WHEN 'dairy_free'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS dairy_free,
  count(DISTINCT CASE WHEN 'nut_allergy'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS nut_allergies,
  count(DISTINCT CASE WHEN p.other_allergies IS NOT NULL AND btrim(p.other_allergies) <> ''::text THEN p.id ELSE NULL::uuid END) AS other_restrictions,
  max(ot.unknown_dates) AS unknown_dates,
  count(DISTINCT p.id) + COALESCE(
    round(count(DISTINCT p.id)::numeric / NULLIF(max(ot.total_known), 0) * max(ot.unknown_dates)),
    0
  )::bigint AS projected_present
FROM profiles p
  JOIN member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id
  JOIN camp_years active_cy ON active_cy.org_id = p.org_id AND active_cy.status = 'active'::text AND cy.year = active_cy.year
  CROSS JOIN LATERAL public.org_event_bounds(p.org_id, active_cy.year) eb
  CROSS JOIN LATERAL (
    SELECT generate_series((eb.event_start - 5)::timestamp, (eb.event_end + 7)::timestamp, '1 day'::interval)::date AS date_value
  ) d
  LEFT JOIN org_totals ot ON ot.org_id = p.org_id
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
CREATE OR REPLACE VIEW public.kitchen_ingredient_needs AS
  SELECT
    m.org_id,
    m.name AS menu_item,
    m.meal_type,
    m.date,
    h.total_present AS headcount,
    m.per_capita_quantity,
    ceiling(h.projected_present::numeric * COALESCE(m.per_capita_quantity, 1::numeric)) AS quantity_needed,
    m.description
  FROM public.menu_items m
  JOIN public.camp_years active_cy
    ON active_cy.org_id = m.org_id AND active_cy.status = 'active'::text
  LEFT JOIN public.daily_headcount h ON h.date_value = m.date AND h.org_id = m.org_id
  WHERE m.year = active_cy.year
  ORDER BY m.org_id, m.date, m.meal_type;
