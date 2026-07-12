-- PLA-944: tshirt_size_totals used cy.year = EXTRACT(year FROM CURRENT_DATE), so off-season /
-- future-year setups saw the wrong (empty) counts. Key it off the org's active camp year, matching
-- the other headcount views (PLA-942).
set lock_timeout = '2s';
set statement_timeout = '60s';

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
