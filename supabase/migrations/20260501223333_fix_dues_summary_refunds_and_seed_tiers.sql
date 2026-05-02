-- PLA-235 — Dues summary excludes refunds + seed missing fee tiers.
-- Parity with WAFW-256 (financial-accuracy bug from stakeholder review).
--
-- Three changes, all driven by the same goal: dues totals shown to admins
-- must match what the org has actually collected and kept.
--
-- 1. Fix `fee_tiers_name_year_key` UNIQUE constraint that's defined on
--    (name, year) without org_id. That prevents two orgs from having a
--    "base" tier for the same year — wrong for a multi-tenant DB. Recreate
--    as (org_id, name, year) UNIQUE so the seed step in change #3 can
--    actually populate every org's missing canonical rows.
--
-- 2. Recreate the `dues_summary` and `member_dues_status` views with
--    refund-aware filters. Both currently filter on `payments.payment_status
--    = 'succeeded'` only — but `payments` carries a separate `refunded_at`
--    timestamp, and a payment can be `succeeded` AND have `refunded_at IS
--    NOT NULL` after a partial/full refund. Plus the `dues_summary` view's
--    LEFT JOIN to payments doesn't actually filter dues_payments rows
--    (nothing in SELECT references `pay.*`), so failed-payment dp rows
--    were already showing up in the totals. Both bugs fixed by routing
--    through a CTE that produces "clean" dues_payments (succeeded AND not
--    refunded), then LEFT JOINing fee_tiers against the CTE.
--
-- 3. Backfill missing canonical fee_tiers rows. For every (org_id, year)
--    tuple with at least one existing fee_tiers row, ensure rows for the
--    four canonical tier names (base, standard, supporter, patron) exist.
--    Defaults: amount = 0 (placeholder; org admin sets price), is_active =
--    true (so the tier appears in the summary), display_name = "Base Dues"
--    / "Standard Dues" / "Supporter Dues" / "Patron Dues". Existing rows
--    are untouched — ON CONFLICT DO NOTHING.

-- ============================================================================
-- 1. fee_tiers UNIQUE constraint: (name, year) → (org_id, name, year)
-- ============================================================================

ALTER TABLE "public"."fee_tiers" DROP CONSTRAINT IF EXISTS "fee_tiers_name_year_key";

ALTER TABLE "public"."fee_tiers"
  ADD CONSTRAINT "fee_tiers_org_name_year_key" UNIQUE ("org_id", "name", "year");

-- ============================================================================
-- 2a. Recreate dues_summary view (refund-aware via clean_dues_payments CTE)
-- ============================================================================

DROP VIEW IF EXISTS "public"."dues_summary";

CREATE VIEW "public"."dues_summary" AS
WITH clean_dues_payments AS (
  -- A dues_payments row counts toward the summary only when both refund
  -- signals are clear: the payments-side flags (status=succeeded AND
  -- refunded_at IS NULL) AND the dues-side flag (refunded = false). The
  -- Givebutter webhook keeps both in sync, but checking both is cheap
  -- and protects against drift from manual admin actions or partial
  -- refunds that touch only one side.
  SELECT dp.*
  FROM dues_payments dp
  JOIN payments pay ON pay.id = dp.payment_id
  WHERE pay.payment_status = 'succeeded'
    AND pay.refunded_at IS NULL
    AND dp.refunded = false
),
active_tiers AS (
  -- Pre-compute the canonical-tier-name → dues_type mapping once so the
  -- main SELECT and the LEFT JOIN ON clause don't repeat the same CASE.
  -- Canonical tier names are coupled to: the seed VALUES near the bottom
  -- of this migration AND the ARRAY filter in member_dues_status. Update
  -- all three together if the catalog changes.
  SELECT
    ft.year,
    ft.org_id,
    ft.display_name,
    ft.amount,
    ft.name AS tier_name,
    CASE ft.name
      WHEN 'base' THEN 'base_dues'
      WHEN 'standard' THEN 'standard_dues'
      WHEN 'supporter' THEN 'supporter_dues'
      WHEN 'patron' THEN 'patron_dues'
    END AS dues_type_key
  FROM fee_tiers ft
  -- Restrict to canonical tier names that map to known dues_type enum
  -- values. Non-canonical tier names (e.g. a custom 'vip' tier) would
  -- produce a dues_type_key that no dues_payments row can match — the
  -- view would silently show member_count=0 for that tier instead of
  -- surfacing the mapping gap. The CASE has no ELSE because this WHERE
  -- already filters to the matched WHEN values; if a new tier joins
  -- the catalog, add it to the CASE AND this filter AND the seed
  -- VALUES below — all three move together.
  WHERE ft.is_active = true
    AND ft.name IN ('base', 'standard', 'supporter', 'patron')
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

-- DROP VIEW removes the prior GRANTs to anon/authenticated/service_role
-- (set by the baseline 20260420072325_remote_schema.sql). Reinstate them
-- so the portal admin dashboard and API readers don't hit
-- permission-denied at runtime post-migration.
GRANT ALL ON TABLE "public"."dues_summary" TO "anon", "authenticated", "service_role";

-- ============================================================================
-- 2b. Recreate member_dues_status view (refund-aware in every subquery)
-- ============================================================================

DROP VIEW IF EXISTS "public"."member_dues_status";

CREATE VIEW "public"."member_dues_status" AS
SELECT
  p.id AS user_id,
  p.name,
  p.email,
  p.status AS member_status,
  p.org_id,
  EXTRACT(year FROM now())::integer AS year,
  EXISTS (
    -- Canonical tier dues_types — coupled to the active_tiers CASE in
    -- dues_summary above and the seed VALUES near the bottom of this
    -- migration. Update all three together if the catalog changes.
    SELECT 1 FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND dp.dues_type = ANY (ARRAY['base_dues'::dues_type, 'standard_dues'::dues_type, 'supporter_dues'::dues_type, 'patron_dues'::dues_type])
      AND pay.payment_status = 'succeeded'
      AND pay.refunded_at IS NULL
      AND dp.refunded = false
      AND dp.year = EXTRACT(year FROM now())::integer
  ) AS has_paid_base_dues,
  EXISTS (
    SELECT 1 FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND dp.dues_type = ANY (ARRAY['rv_30amp'::dues_type, 'rv_50amp'::dues_type])
      AND pay.payment_status = 'succeeded'
      AND pay.refunded_at IS NULL
      AND dp.refunded = false
      AND dp.year = EXTRACT(year FROM now())::integer
  ) AS has_paid_rv_dues,
  (SELECT dp.dues_type::text FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND dp.dues_type = ANY (ARRAY['rv_30amp'::dues_type, 'rv_50amp'::dues_type])
      AND pay.payment_status = 'succeeded'
      AND pay.refunded_at IS NULL
      AND dp.refunded = false
      AND dp.year = EXTRACT(year FROM now())::integer
    LIMIT 1) AS rv_type,
  COALESCE((
    SELECT sum(dp.total) FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND pay.payment_status = 'succeeded'
      AND pay.refunded_at IS NULL
      AND dp.refunded = false
      AND dp.year = EXTRACT(year FROM now())::integer
      AND dp.dues_type = ANY (ARRAY['base_dues'::dues_type, 'standard_dues'::dues_type, 'supporter_dues'::dues_type, 'patron_dues'::dues_type, 'rv_30amp'::dues_type, 'rv_50amp'::dues_type])
  ), 0::numeric) AS total_paid,
  COALESCE((
    SELECT sum(dp.total) FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND pay.payment_status = 'succeeded'
      AND pay.refunded_at IS NULL
      AND dp.refunded = false
      AND dp.year = EXTRACT(year FROM now())::integer
      AND dp.dues_type = 'donation'::dues_type
  ), 0::numeric) AS total_donations,
  EXISTS (
    SELECT 1 FROM shelters s
    WHERE s.owner_user_id = p.id
      AND s.shelter_type = ANY (ARRAY['rv'::text, 'trailer'::text])
      AND s.year = EXTRACT(year FROM now())::integer
  ) AS owns_rv_shelter,
  (SELECT s.rv_amperage FROM shelters s
    WHERE s.owner_user_id = p.id
      AND s.shelter_type = ANY (ARRAY['rv'::text, 'trailer'::text])
      AND s.year = EXTRACT(year FROM now())::integer
    LIMIT 1) AS rv_amperage
FROM profiles p
WHERE (p.status = ANY (ARRAY['approved'::text, 'active'::text]))
   OR (p.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))
ORDER BY p.name;

-- Same grant restoration as for dues_summary above — DROP VIEW cascaded
-- the prior privileges away.
GRANT ALL ON TABLE "public"."member_dues_status" TO "anon", "authenticated", "service_role";

-- ============================================================================
-- 3. Seed missing canonical fee_tiers rows for each (org_id, year)
-- ============================================================================

-- For every (org_id, year) tuple that already has at least one fee_tiers row,
-- ensure the four canonical tier names exist. New rows default to amount = 0
-- (placeholder; admin sets price) and is_active = true (so they appear in
-- the summary). Existing rows are not touched — ON CONFLICT DO NOTHING.
--
-- Canonical tier names — coupled to the active_tiers CASE in dues_summary
-- and the dues_type ARRAY filters in member_dues_status. Update all three
-- together if the catalog changes.
INSERT INTO fee_tiers (id, name, display_name, amount, year, is_active, org_id)
SELECT
  gen_random_uuid(),
  canonical.name,
  canonical.display_name,
  0::numeric,
  existing.year,
  true,
  existing.org_id
FROM (
  SELECT DISTINCT org_id, year FROM fee_tiers
) AS existing
CROSS JOIN (VALUES
  ('base',      'Base Dues'),
  ('standard',  'Standard Dues'),
  ('supporter', 'Supporter Dues'),
  ('patron',    'Patron Dues')
) AS canonical(name, display_name)
ON CONFLICT (org_id, name, year) DO NOTHING;
