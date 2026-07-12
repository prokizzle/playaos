-- PLA-946 (slice of PLA-945): rv_amperage_totals / shelter_type_distribution / shelter_occupancy
-- filtered shelters by year = EXTRACT(year FROM now()) (server calendar year), so off-season /
-- future-year setups saw wrong or empty data. Key them off the org's active camp year via a
-- camp_years join (s.year = active_cy.year), matching PLA-942/944.
set lock_timeout = '2s';
set statement_timeout = '60s';

CREATE OR REPLACE VIEW public.rv_amperage_totals AS
  SELECT s.org_id,
    COALESCE(s.rv_amperage::text, 'Unknown'::text) AS amperage,
    count(*) AS rv_count,
    COALESCE(sum(s.rv_length_ft), 0::bigint) AS total_length_ft
  FROM shelters s
    JOIN camp_years active_cy ON active_cy.org_id = s.org_id AND active_cy.status = 'active'::text AND s.year = active_cy.year
  WHERE s.shelter_type = 'rv'::text
  GROUP BY s.org_id, s.rv_amperage
  ORDER BY s.org_id, s.rv_amperage;

CREATE OR REPLACE VIEW public.shelter_type_distribution AS
  SELECT s.org_id,
    s.shelter_type,
    count(*) AS shelter_count,
    COALESCE(sum(s.max_occupants), 0::bigint) AS total_capacity,
    count(DISTINCT sa.user_id) AS current_occupants
  FROM shelters s
    JOIN camp_years active_cy ON active_cy.org_id = s.org_id AND active_cy.status = 'active'::text AND s.year = active_cy.year
    LEFT JOIN shelter_assignments sa ON s.id = sa.shelter_id AND sa.org_id = s.org_id
  GROUP BY s.org_id, s.shelter_type
  ORDER BY s.org_id, (count(*)) DESC;

CREATE OR REPLACE VIEW public.shelter_occupancy AS
  SELECT s.org_id,
    s.id AS shelter_id,
    s.name AS shelter_name,
    s.shelter_type,
    s.rv_amperage,
    s.max_occupants,
    owner.name AS owner_name,
    owner.id AS owner_id,
    array_agg(DISTINCT member.name ORDER BY member.name) FILTER (WHERE member.name IS NOT NULL) AS members,
    count(DISTINCT sa.user_id) AS occupant_count
  FROM shelters s
    JOIN camp_years active_cy ON active_cy.org_id = s.org_id AND active_cy.status = 'active'::text AND s.year = active_cy.year
    LEFT JOIN profiles owner ON owner.id = s.owner_user_id AND owner.org_id = s.org_id
    LEFT JOIN shelter_assignments sa ON sa.shelter_id = s.id AND sa.org_id = s.org_id
    LEFT JOIN profiles member ON member.id = sa.user_id AND member.org_id = s.org_id
  GROUP BY s.org_id, s.id, s.name, s.shelter_type, s.rv_amperage, s.max_occupants, owner.name, owner.id
  ORDER BY s.org_id, s.name;
