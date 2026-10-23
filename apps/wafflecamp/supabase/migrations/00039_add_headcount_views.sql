-- Headcount and logistics views for Phase 1
-- Per NotebookLM: Daily census, dietary breakdown, RV/shelter counts, shift eligibility, swag

-- 1. Daily headcount view (who is present on any given date)
CREATE OR REPLACE VIEW daily_headcount AS
SELECT
  d.date_value,
  COUNT(DISTINCT p.id) as total_present,
  COUNT(DISTINCT CASE WHEN 'vegan' = ANY(p.dietary_restrictions) THEN p.id END) as vegans,
  COUNT(DISTINCT CASE WHEN 'vegetarian' = ANY(p.dietary_restrictions) THEN p.id END) as vegetarians,
  COUNT(DISTINCT CASE WHEN 'gluten-free' = ANY(p.dietary_restrictions) THEN p.id END) as gluten_free,
  COUNT(DISTINCT CASE WHEN 'dairy-free' = ANY(p.dietary_restrictions) THEN p.id END) as dairy_free,
  COUNT(DISTINCT CASE WHEN 'nut-allergy' = ANY(p.dietary_restrictions) THEN p.id END) as nut_allergies
FROM
  (SELECT generate_series(
    '2025-08-20'::date,  -- Build week start
    '2025-09-08'::date,  -- Strike end
    '1 day'::interval
  )::date as date_value) d
CROSS JOIN profiles p
WHERE
  p.role IN ('member', 'admin')
  AND p.is_attending_this_year = true
  AND (p.arrival_date IS NULL OR p.arrival_date <= d.date_value)
  AND (p.departure_date IS NULL OR p.departure_date >= d.date_value)
GROUP BY d.date_value
ORDER BY d.date_value;

-- 2. RV amperage breakdown
CREATE OR REPLACE VIEW rv_amperage_totals AS
SELECT
  COALESCE(s.rv_amperage::text, 'Unknown') as amperage,
  COUNT(*) as rv_count,
  COALESCE(SUM(s.rv_length_ft), 0) as total_length_ft
FROM shelters s
WHERE s.shelter_type = 'rv'
GROUP BY s.rv_amperage
ORDER BY s.rv_amperage;

-- 3. Shelter type distribution
CREATE OR REPLACE VIEW shelter_type_distribution AS
SELECT
  s.shelter_type,
  COUNT(*) as shelter_count,
  COALESCE(SUM(s.max_occupants), 0) as total_capacity,
  COUNT(DISTINCT sa.user_id) as current_occupants
FROM shelters s
LEFT JOIN shelter_assignments sa ON s.id = sa.shelter_id
GROUP BY s.shelter_type
ORDER BY shelter_count DESC;

-- 4. Shelter occupancy (who is in each shelter)
CREATE OR REPLACE VIEW shelter_occupancy AS
SELECT
  s.id as shelter_id,
  s.name as shelter_name,
  s.shelter_type,
  s.rv_amperage,
  s.max_occupants,
  owner.name as owner_name,
  owner.id as owner_id,
  ARRAY_AGG(DISTINCT member.name ORDER BY member.name) FILTER (WHERE member.name IS NOT NULL) as members,
  COUNT(DISTINCT sa.user_id) as occupant_count
FROM shelters s
LEFT JOIN profiles owner ON s.owner_user_id = owner.id
LEFT JOIN shelter_assignments sa ON s.id = sa.shelter_id
LEFT JOIN profiles member ON sa.user_id = member.id
GROUP BY s.id, s.name, s.shelter_type, s.rv_amperage, s.max_occupants, owner.name, owner.id
ORDER BY s.name;

-- 5. Build week headcount (SAP count)
CREATE OR REPLACE VIEW build_week_headcount AS
SELECT
  COUNT(DISTINCT p.id) as sap_count,
  COUNT(DISTINCT CASE WHEN p.is_build_week = true THEN p.id END) as confirmed_build_week,
  COUNT(DISTINCT CASE WHEN p.build_arrival_date IS NOT NULL THEN p.id END) as has_build_arrival
FROM profiles p
WHERE
  p.role IN ('member', 'admin')
  AND p.is_attending_this_year = true
  AND (
    p.is_build_week = true
    OR p.arrival_date < '2025-08-25'  -- Before gates open
  );

-- 6. Strike crew headcount
CREATE OR REPLACE VIEW strike_crew_headcount AS
SELECT
  COUNT(DISTINCT p.id) as strike_crew_count
FROM profiles p
WHERE
  p.role IN ('member', 'admin')
  AND p.is_attending_this_year = true
  AND (
    p.is_strike = true
    OR p.departure_date > '2025-09-01'  -- After burn ends
  );

-- 7. T-shirt size aggregation
CREATE OR REPLACE VIEW tshirt_size_totals AS
SELECT
  COALESCE(p.tshirt_size, 'Not specified') as size,
  COUNT(*) as count
FROM profiles p
WHERE
  p.role IN ('member', 'admin')
  AND p.is_attending_this_year = true
GROUP BY p.tshirt_size
ORDER BY
  CASE p.tshirt_size
    WHEN 'XS' THEN 1
    WHEN 'S' THEN 2
    WHEN 'M' THEN 3
    WHEN 'L' THEN 4
    WHEN 'XL' THEN 5
    WHEN '2XL' THEN 6
    WHEN '3XL' THEN 7
    ELSE 8
  END;

-- 8. Shift eligibility pool (members available for shifts on each day)
CREATE OR REPLACE VIEW shift_eligibility_pool AS
SELECT
  s.id as shift_id,
  s.shift_date,
  st.name as shift_type,
  p.id as profile_id,
  p.name as member_name,
  CASE
    WHEN p.arrival_date IS NULL OR p.departure_date IS NULL THEN false
    WHEN s.shift_date::date >= p.arrival_date AND s.shift_date::date <= p.departure_date THEN true
    ELSE false
  END as is_eligible
FROM shifts s
JOIN shift_types st ON s.shift_type_id = st.id
CROSS JOIN profiles p
WHERE
  p.role IN ('member', 'admin')
  AND p.is_attending_this_year = true
ORDER BY s.shift_date, st.name, p.name;

-- Grant select on views (for RLS bypass in service role)
GRANT SELECT ON daily_headcount TO authenticated;
GRANT SELECT ON rv_amperage_totals TO authenticated;
GRANT SELECT ON shelter_type_distribution TO authenticated;
GRANT SELECT ON shelter_occupancy TO authenticated;
GRANT SELECT ON build_week_headcount TO authenticated;
GRANT SELECT ON strike_crew_headcount TO authenticated;
GRANT SELECT ON tshirt_size_totals TO authenticated;
GRANT SELECT ON shift_eligibility_pool TO authenticated;

COMMENT ON VIEW daily_headcount IS 'Daily census with dietary breakdown for meal planning';
COMMENT ON VIEW rv_amperage_totals IS 'RV amperage totals for generator sizing';
COMMENT ON VIEW shelter_type_distribution IS 'Shelter type counts for placement planning';
COMMENT ON VIEW shelter_occupancy IS 'Who is in each shelter with occupant list';
COMMENT ON VIEW build_week_headcount IS 'SAP count for build week early arrivals';
COMMENT ON VIEW strike_crew_headcount IS 'Strike crew availability count';
COMMENT ON VIEW tshirt_size_totals IS 'T-shirt size aggregation for swag ordering';
COMMENT ON VIEW shift_eligibility_pool IS 'Which members are eligible for which shifts based on dates';
