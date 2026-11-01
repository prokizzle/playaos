-- Keep the historical annual projection intact while adding a canonical event projection.
SET lock_timeout = '5s';
SET statement_timeout = '30s';

CREATE OR REPLACE VIEW public.event_dues_summary WITH (security_invoker = true) AS
WITH clean_dues_payments AS (
  SELECT dp.*
  FROM public.dues_payments dp
  JOIN public.payments pay ON pay.id = dp.payment_id AND pay.org_id = dp.org_id
  WHERE pay.payment_status = 'succeeded'
    AND pay.refunded_at IS NULL
    AND dp.refunded = false
), active_tiers AS (
  SELECT
    ft.event_id,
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
  FROM public.fee_tiers ft
  WHERE ft.is_active = true
    AND ft.name IN ('base_dues', 'standard', 'supporter', 'patron')
    AND ft.event_id IS NOT NULL
)
SELECT
  NULL::integer AS year,
  t.dues_type_key AS dues_type,
  t.display_name,
  t.amount AS tier_price,
  t.org_id,
  count(DISTINCT dp.user_id) AS member_count,
  coalesce(sum(dp.total), 0::numeric) AS total_collected,
  count(dp.id) AS payment_count,
  t.event_id
FROM active_tiers t
LEFT JOIN clean_dues_payments dp
  ON dp.org_id = t.org_id
  AND dp.dues_type::text = t.dues_type_key
  AND dp.event_id = t.event_id
GROUP BY t.event_id, t.tier_name, t.dues_type_key, t.display_name, t.amount, t.org_id

UNION ALL

SELECT
  NULL::integer,
  dp.dues_type::text,
  'Donations'::text,
  NULL::numeric,
  dp.org_id,
  count(DISTINCT dp.user_id),
  coalesce(sum(dp.total), 0::numeric),
  count(dp.id),
  dp.event_id
FROM clean_dues_payments dp
WHERE dp.dues_type = 'donation'::public.dues_type
  AND dp.event_id IS NOT NULL
GROUP BY dp.event_id, dp.dues_type, dp.org_id

UNION ALL

SELECT
  NULL::integer,
  dp.dues_type::text,
  'Other'::text,
  NULL::numeric,
  dp.org_id,
  count(DISTINCT dp.user_id),
  coalesce(sum(dp.total), 0::numeric),
  count(dp.id),
  dp.event_id
FROM clean_dues_payments dp
WHERE dp.dues_type = 'other'::public.dues_type
  AND dp.event_id IS NOT NULL
GROUP BY dp.event_id, dp.dues_type, dp.org_id
ORDER BY 1 DESC NULLS LAST, 9, 2;

-- Finance aggregates are read through privileged server-side query helpers only.
REVOKE ALL ON public.event_dues_summary FROM anon, authenticated;
