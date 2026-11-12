SET lock_timeout = '2s';
SET statement_timeout = '20s';

-- playa-0i3qp.11.103 + playa-0i3qp.11.99: the annual dues views count annual rows only.
--
-- ADR-132's annual ledger is event_id IS NULL (get_amount_owed, get_amount_paid and
-- get_payment_status, 20261105120000). dues_summary had no event filter: an event's tiers keep
-- ft.year, so with two events of one year sharing a dues_type each tier row summed both events'
-- lines. member_dues_status counted event-attributed lines as annual payments. Event scope reads
-- event_dues_summary and event_member_dues_status, which are unchanged.
--
-- Same columns, order and types in both views, so CREATE OR REPLACE keeps the existing grants
-- (service_role only: dues_summary's REVOKE from anon and authenticated stays, and neither view
-- grants anything to anon, authenticated or rls_client). WITH (security_invoker = true) is
-- restated because CREATE OR REPLACE VIEW resets view options the statement does not list.
--
-- Deploy order: the deployed app reads these views only on an annual scope, which resolves only
-- for a year with no event, so applying this before the app deploys changes no rendered screen.

CREATE OR REPLACE VIEW public.dues_summary WITH (security_invoker = true) AS
WITH clean_dues_payments AS (
  SELECT dp.*
  FROM dues_payments dp
  JOIN payments pay ON pay.id = dp.payment_id
  WHERE pay.payment_status = 'succeeded'
    AND pay.refunded_at IS NULL
    AND dp.refunded = false
    -- Annual lines only (ADR-132): an event's lines are event_dues_summary's.
    AND dp.event_id IS NULL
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
    -- Annual tiers only: an event's tiers keep ft.year, so two events of one year would each
    -- sum the other's lines too.
    AND ft.event_id IS NULL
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

CREATE OR REPLACE VIEW "public"."member_dues_status"
WITH (security_invoker = true) AS
SELECT
  p.id AS user_id,
  p.name,
  p.email,
  p.status AS member_status,
  p.org_id,
  cy.year,
  COALESCE(dp_agg.has_paid_base_dues, false) AS has_paid_base_dues,
  COALESCE(dp_agg.has_paid_rv_dues, false) AS has_paid_rv_dues,
  dp_agg.rv_type,
  COALESCE(dp_agg.total_paid, 0::numeric) AS total_paid,
  COALESCE(dp_agg.total_donations, 0::numeric) AS total_donations,
  COALESCE(s_agg.owns_rv_shelter, false) AS owns_rv_shelter,
  s_agg.rv_amperage,
  att.attendance_response,
  -- has_user_logged_in looks up auth.users.id, which is the Supabase user id, not the profile id.
  COALESCE(public.has_user_logged_in(p.supabase_user_id), false) AS has_logged_in
FROM profiles p
LEFT JOIN LATERAL (
  SELECT c.year
  FROM camp_years c
  WHERE c.org_id = p.org_id
    AND c.status = 'active'
  ORDER BY c.year DESC
  LIMIT 1
) cy ON true
LEFT JOIN LATERAL (
  SELECT
    -- Net of reversals: a void or refund line (negative total) cancels the payment it reverses.
    -- A $0 line (a comp) still counts as paid unless a reversal line exists for that type.
    (COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = ANY (ARRAY['base_dues'::dues_type, 'standard_dues'::dues_type, 'supporter_dues'::dues_type, 'patron_dues'::dues_type])), 0::numeric) > 0
      OR (COALESCE(bool_or(dp.dues_type = ANY (ARRAY['base_dues'::dues_type, 'standard_dues'::dues_type, 'supporter_dues'::dues_type, 'patron_dues'::dues_type]) AND dp.total = 0), false)
        AND NOT COALESCE(bool_or(dp.dues_type = ANY (ARRAY['base_dues'::dues_type, 'standard_dues'::dues_type, 'supporter_dues'::dues_type, 'patron_dues'::dues_type]) AND dp.total < 0), false))) AS has_paid_base_dues,
    (CASE
      WHEN COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = 'rv_50amp'::dues_type), 0::numeric) > 0 THEN 'rv_50amp'::text
      WHEN COALESCE(bool_or(dp.dues_type = 'rv_50amp'::dues_type AND dp.total = 0), false) AND NOT COALESCE(bool_or(dp.dues_type = 'rv_50amp'::dues_type AND dp.total < 0), false) THEN 'rv_50amp'::text
      WHEN COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = 'rv_30amp'::dues_type), 0::numeric) > 0 THEN 'rv_30amp'::text
      WHEN COALESCE(bool_or(dp.dues_type = 'rv_30amp'::dues_type AND dp.total = 0), false) AND NOT COALESCE(bool_or(dp.dues_type = 'rv_30amp'::dues_type AND dp.total < 0), false) THEN 'rv_30amp'::text
      END) IS NOT NULL AS has_paid_rv_dues,
    CASE
      WHEN COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = 'rv_50amp'::dues_type), 0::numeric) > 0 THEN 'rv_50amp'::text
      WHEN COALESCE(bool_or(dp.dues_type = 'rv_50amp'::dues_type AND dp.total = 0), false) AND NOT COALESCE(bool_or(dp.dues_type = 'rv_50amp'::dues_type AND dp.total < 0), false) THEN 'rv_50amp'::text
      WHEN COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = 'rv_30amp'::dues_type), 0::numeric) > 0 THEN 'rv_30amp'::text
      WHEN COALESCE(bool_or(dp.dues_type = 'rv_30amp'::dues_type AND dp.total = 0), false) AND NOT COALESCE(bool_or(dp.dues_type = 'rv_30amp'::dues_type AND dp.total < 0), false) THEN 'rv_30amp'::text
      END AS rv_type,
    COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = ANY (ARRAY['base_dues'::dues_type, 'standard_dues'::dues_type, 'supporter_dues'::dues_type, 'patron_dues'::dues_type, 'rv_30amp'::dues_type, 'rv_50amp'::dues_type])), 0::numeric) AS total_paid,
    COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = 'donation'::dues_type), 0::numeric) AS total_donations
  FROM dues_payments dp
  JOIN payments pay ON pay.id = dp.payment_id AND pay.org_id = p.org_id
  WHERE dp.user_id = p.id
    AND dp.org_id = p.org_id
    AND pay.payment_status = 'succeeded'
    AND pay.refunded_at IS NULL
    AND dp.refunded = false
    AND dp.year = cy.year
    -- Annual lines only (ADR-132), as get_amount_paid counts them; event_member_dues_status
    -- reads an event's lines.
    AND dp.event_id IS NULL
) dp_agg ON true
LEFT JOIN LATERAL (
  SELECT
    (count(*) > 0) AS owns_rv_shelter,
    (array_agg(s.rv_amperage))[1] AS rv_amperage
  FROM shelters s
  WHERE s.owner_user_id = p.id
    AND s.org_id = p.org_id
    AND s.shelter_type = ANY (ARRAY['rv'::text, 'trailer'::text])
    AND s.year = cy.year
) s_agg ON true
LEFT JOIN LATERAL (
  SELECT mcy.attendance_response
  FROM member_camp_years mcy
  WHERE mcy.user_id = p.id
    AND mcy.org_id = p.org_id
    AND mcy.year = cy.year
  LIMIT 1
) att ON true
WHERE (p.status = ANY (ARRAY['approved'::text, 'active'::text]))
   OR (p.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))
ORDER BY p.name;
