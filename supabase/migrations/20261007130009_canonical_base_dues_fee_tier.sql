-- Waffles cutover (decision D2): the base-dues fee tier is named `base_dues`.
--
-- The Givebutter base-dues gate, the catalog active tier, scholarship provider writes and the
-- tier-drift job all look up `fee_tiers.name = 'base_dues'`, and the Waffles import renames its
-- legacy `base` tier to `base_dues`. PlayaOS itself still named the tier `base`: the PLA-235 seed
-- (20260501223333) created a `base` row for every org-year, and `dues_summary` only accepted
-- `base`. Left alone, an imported camp's Base Dues row would drop out of `dues_summary`, and a
-- native camp could never satisfy the base_dues gate.
--
-- 1. Rename every `base` fee tier to `base_dues` unless that org-year already has a `base_dues`
--    row (fee_tiers_org_name_year_key is UNIQUE (org_id, name, year)). A colliding pair is left
--    for an admin to reconcile and reported with a NOTICE.
-- 2. Redefine `dues_summary` so the canonical tier list reads `base_dues`.
--
-- Unaffected on purpose: `profiles.selected_dues_tier` and the Givebutter widget tier keys keep
-- the member-facing key `base` (portal-data maps it to the `base_dues` fee tier), and
-- `fee_assignments.fee_type` 'base' | 'addon' is a different concept.

SET lock_timeout = '2s';
SET statement_timeout = '30s';

UPDATE public.fee_tiers AS ft
SET name = 'base_dues'
WHERE ft.name = 'base'
  AND NOT EXISTS (
    SELECT 1
    FROM public.fee_tiers AS other
    WHERE other.org_id = ft.org_id
      AND other.year = ft.year
      AND other.name = 'base_dues'
  );

DO $$
DECLARE
  remaining integer;
BEGIN
  SELECT count(*) INTO remaining FROM public.fee_tiers WHERE name = 'base';
  IF remaining > 0 THEN
    RAISE NOTICE '% fee_tiers row(s) named base were not renamed: their org-year already has a base_dues tier', remaining;
  END IF;
END;
$$;

-- Same columns, same order and types as 20260501223333, so CREATE OR REPLACE is allowed.
-- Canonical tier names stay coupled to the dues_type ARRAY filters in member_dues_status.
--
-- security_invoker: the view is owned by postgres, and 20260501223333 GRANTs ALL on it to anon
-- and authenticated. Without the reloption every PostgREST caller read dues totals for every
-- org through the owner's RLS bypass. Every reader (finance summary, dashboard, admin payments,
-- REST /dues/summary) goes through dbAdmin, so the browser-role grants are revoked below too.
CREATE OR REPLACE VIEW public.dues_summary WITH (security_invoker = true) AS
WITH clean_dues_payments AS (
  SELECT dp.*
  FROM dues_payments dp
  JOIN payments pay ON pay.id = dp.payment_id
  WHERE pay.payment_status = 'succeeded'
    AND pay.refunded_at IS NULL
    AND dp.refunded = false
),
active_tiers AS (
  SELECT
    ft.year,
    ft.org_id,
    ft.display_name,
    ft.amount,
    ft.name AS tier_name,
    CASE ft.name
      WHEN 'base_dues' THEN 'base_dues'
      WHEN 'standard' THEN 'standard_dues'
      WHEN 'supporter' THEN 'supporter_dues'
      WHEN 'patron' THEN 'patron_dues'
    END AS dues_type_key
  FROM fee_tiers ft
  WHERE ft.is_active = true
    AND ft.name IN ('base_dues', 'standard', 'supporter', 'patron')
)
SELECT
  t.year,
  t.dues_type_key AS dues_type,
  t.display_name,
  t.amount AS tier_price,
  t.org_id,
  count(DISTINCT dp.user_id) AS member_count,
  COALESCE(sum(dp.total), 0::numeric) AS total_collected,
  count(dp.id) AS payment_count
FROM active_tiers t
LEFT JOIN clean_dues_payments dp
  ON dp.dues_type::text = t.dues_type_key
  AND dp.year = t.year
  AND dp.org_id = t.org_id
GROUP BY t.year, t.tier_name, t.dues_type_key, t.display_name, t.amount, t.org_id

UNION ALL

SELECT
  dp.year,
  dp.dues_type::text AS dues_type,
  'Donations' AS display_name,
  NULL::numeric AS tier_price,
  dp.org_id,
  count(DISTINCT dp.user_id) AS member_count,
  COALESCE(sum(dp.total), 0::numeric) AS total_collected,
  count(dp.id) AS payment_count
FROM clean_dues_payments dp
WHERE dp.dues_type = 'donation'::dues_type
GROUP BY dp.year, dp.dues_type, dp.org_id

UNION ALL

SELECT
  dp.year,
  dp.dues_type::text AS dues_type,
  'Other' AS display_name,
  NULL::numeric AS tier_price,
  dp.org_id,
  count(DISTINCT dp.user_id) AS member_count,
  COALESCE(sum(dp.total), 0::numeric) AS total_collected,
  count(dp.id) AS payment_count
FROM clean_dues_payments dp
WHERE dp.dues_type = 'other'::dues_type
GROUP BY dp.year, dp.dues_type, dp.org_id

ORDER BY 1 DESC, 2;

-- No browser role reads this view; rls_client inherits authenticated, and no dbRls caller uses it.
REVOKE ALL ON TABLE public.dues_summary FROM anon, authenticated;
