-- Normalize profile admin sub-roles to the allowlist used by requireAdminContext.
-- Legacy defaults like ARRAY[''] and arbitrary junk strings must not grant admin access.

WITH normalized_profiles AS (
  SELECT
    p.id,
    COALESCE(
      array_agg(trimmed.role ORDER BY trimmed.ord) FILTER (
        WHERE trimmed.role = ANY (ARRAY['finance', 'operations', 'membership', 'scholarship'])
      ),
      ARRAY[]::text[]
    ) AS admin_roles
  FROM public.profiles p
  LEFT JOIN LATERAL (
    SELECT btrim(raw.role) AS role, raw.ord
    FROM unnest(p.admin_roles) WITH ORDINALITY AS raw(role, ord)
  ) trimmed ON true
  GROUP BY p.id
)
UPDATE public.profiles p
SET admin_roles = normalized_profiles.admin_roles
FROM normalized_profiles
WHERE p.id = normalized_profiles.id
  AND p.admin_roles IS DISTINCT FROM normalized_profiles.admin_roles;
