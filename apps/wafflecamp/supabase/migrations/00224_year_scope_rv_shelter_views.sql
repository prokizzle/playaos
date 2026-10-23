-- WAFW-271: Scope rv_amperage_totals and shelter_type_distribution to current year.
--
-- These views were created before shelters had a `year` column and were never
-- updated when the rest of the headcount/logistics views were year-scoped.
-- Without the filter they aggregate all shelters across every camp year,
-- causing the Logistics Dashboard to show inflated RV and shelter counts.

DROP VIEW IF EXISTS rv_amperage_totals;
DROP VIEW IF EXISTS shelter_type_distribution;

CREATE VIEW rv_amperage_totals AS
SELECT
  COALESCE(s.rv_amperage::text, 'Unknown') AS amperage,
  COUNT(*) AS rv_count,
  COALESCE(SUM(s.rv_length_ft), 0) AS total_length_ft
FROM shelters s
WHERE s.shelter_type = 'rv'
  AND s.year = EXTRACT(YEAR FROM CURRENT_DATE)
GROUP BY s.rv_amperage
ORDER BY s.rv_amperage;

CREATE VIEW shelter_type_distribution AS
SELECT
  s.shelter_type,
  COUNT(*) AS shelter_count,
  COALESCE(SUM(s.max_occupants), 0) AS total_capacity,
  COUNT(DISTINCT sa.user_id) AS current_occupants
FROM shelters s
LEFT JOIN shelter_assignments sa ON s.id = sa.shelter_id
WHERE s.year = EXTRACT(YEAR FROM CURRENT_DATE)
GROUP BY s.shelter_type
ORDER BY shelter_count DESC;

GRANT SELECT ON rv_amperage_totals TO authenticated;
GRANT SELECT ON shelter_type_distribution TO authenticated;
