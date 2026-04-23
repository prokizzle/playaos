-- Add org_id to shelter aggregate views used by tenant-scoped queries.

DROP VIEW IF EXISTS public.rv_amperage_totals;
CREATE VIEW public.rv_amperage_totals AS
SELECT
  s.org_id,
  COALESCE(s.rv_amperage::text, 'Unknown'::text) AS amperage,
  count(*) AS rv_count,
  COALESCE(sum(s.rv_length_ft), 0::bigint) AS total_length_ft
FROM shelters s
WHERE s.shelter_type = 'rv'::text
GROUP BY s.org_id, s.rv_amperage
ORDER BY s.org_id, s.rv_amperage;

DROP VIEW IF EXISTS public.shelter_occupancy;
CREATE VIEW public.shelter_occupancy AS
SELECT
  s.org_id,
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
LEFT JOIN profiles owner
  ON s.owner_user_id = owner.id
  AND owner.org_id = s.org_id
LEFT JOIN shelter_assignments sa
  ON s.id = sa.shelter_id
  AND sa.org_id = s.org_id
LEFT JOIN profiles member
  ON sa.user_id = member.id
  AND member.org_id = s.org_id
GROUP BY s.org_id, s.id, s.name, s.shelter_type, s.rv_amperage, s.max_occupants, owner.name, owner.id
ORDER BY s.org_id, s.name;

DROP VIEW IF EXISTS public.shelter_type_distribution;
CREATE VIEW public.shelter_type_distribution AS
SELECT
  s.org_id,
  s.shelter_type,
  count(*) AS shelter_count,
  COALESCE(sum(s.max_occupants), 0::bigint) AS total_capacity,
  count(DISTINCT sa.user_id) AS current_occupants
FROM shelters s
LEFT JOIN shelter_assignments sa
  ON s.id = sa.shelter_id
  AND sa.org_id = s.org_id
GROUP BY s.org_id, s.shelter_type
ORDER BY s.org_id, count(*) DESC;

REVOKE ALL ON TABLE public.rv_amperage_totals FROM anon, authenticated, service_role;
GRANT SELECT ON TABLE public.rv_amperage_totals TO authenticated;
GRANT SELECT ON TABLE public.rv_amperage_totals TO service_role;

REVOKE ALL ON TABLE public.shelter_occupancy FROM anon, authenticated, service_role;
GRANT SELECT ON TABLE public.shelter_occupancy TO authenticated;
GRANT SELECT ON TABLE public.shelter_occupancy TO service_role;

REVOKE ALL ON TABLE public.shelter_type_distribution FROM anon, authenticated, service_role;
GRANT SELECT ON TABLE public.shelter_type_distribution TO authenticated;
GRANT SELECT ON TABLE public.shelter_type_distribution TO service_role;
