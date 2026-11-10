SET lock_timeout = '2s';
SET statement_timeout = '20s';

-- playa-0i3qp.11.86: has_paid_base_dues / has_paid_rv_dues were bool_or over the
-- matching dues lines, so a reversal line (a void or manual refund writes a
-- negative line with the same dues_type) still counted as paid while total_paid
-- netted to 0. The flags now net the lines: base is paid when its sum is
-- positive, or when a $0 line exists (a comp) and no reversal line does.
-- rv_type is the RV type the member still holds by that rule, per type, and
-- 50amp wins whenever it qualifies (paid, or an unreversed comp) over any 30amp: a full void or refund gives NULL, and a 30amp refund repaid as
-- 50amp gives rv_50amp. has_paid_rv_dues is rv_type IS NOT NULL, so the flag and
-- the amp badge cannot disagree.
--
-- Same columns in the same order in both views, so CREATE OR REPLACE keeps the
-- existing grants (event_member_dues_status keeps its REVOKE). WITH
-- (security_invoker = true) is restated because CREATE OR REPLACE VIEW resets
-- view options the statement does not list.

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

CREATE OR REPLACE VIEW public.event_member_dues_status
WITH (security_invoker = true)
AS
SELECT
  ep.org_id,
  ep.event_id,
  p.id AS user_id,
  p.name,
  p.email,
  p.status AS member_status,
  ep.status AS participation_status,
  ep.attendance_response,
  COALESCE(dp_agg.has_paid_base_dues, false) AS has_paid_base_dues,
  COALESCE(dp_agg.has_paid_rv_dues, false) AS has_paid_rv_dues,
  dp_agg.rv_type,
  COALESCE(dp_agg.total_paid, 0::numeric) AS total_paid,
  COALESCE(dp_agg.total_donations, 0::numeric) AS total_donations,
  COALESCE(s_agg.owns_rv_shelter, false) AS owns_rv_shelter,
  s_agg.rv_amperage
FROM public.event_participations ep
JOIN public.profiles p ON p.org_id = ep.org_id AND p.id = ep.profile_id
LEFT JOIN LATERAL (
  SELECT
    -- Net of reversals: a void or refund line (negative total) cancels the payment it reverses.
    -- A $0 line (a comp) still counts as paid unless a reversal line exists for that type.
    (COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = ANY (ARRAY['base_dues'::public.dues_type, 'standard_dues'::public.dues_type, 'supporter_dues'::public.dues_type, 'patron_dues'::public.dues_type])), 0::numeric) > 0
      OR (COALESCE(bool_or(dp.dues_type = ANY (ARRAY['base_dues'::public.dues_type, 'standard_dues'::public.dues_type, 'supporter_dues'::public.dues_type, 'patron_dues'::public.dues_type]) AND dp.total = 0), false)
        AND NOT COALESCE(bool_or(dp.dues_type = ANY (ARRAY['base_dues'::public.dues_type, 'standard_dues'::public.dues_type, 'supporter_dues'::public.dues_type, 'patron_dues'::public.dues_type]) AND dp.total < 0), false))) AS has_paid_base_dues,
    (CASE
      WHEN COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = 'rv_50amp'::public.dues_type), 0::numeric) > 0 THEN 'rv_50amp'::text
      WHEN COALESCE(bool_or(dp.dues_type = 'rv_50amp'::public.dues_type AND dp.total = 0), false) AND NOT COALESCE(bool_or(dp.dues_type = 'rv_50amp'::public.dues_type AND dp.total < 0), false) THEN 'rv_50amp'::text
      WHEN COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = 'rv_30amp'::public.dues_type), 0::numeric) > 0 THEN 'rv_30amp'::text
      WHEN COALESCE(bool_or(dp.dues_type = 'rv_30amp'::public.dues_type AND dp.total = 0), false) AND NOT COALESCE(bool_or(dp.dues_type = 'rv_30amp'::public.dues_type AND dp.total < 0), false) THEN 'rv_30amp'::text
      END) IS NOT NULL AS has_paid_rv_dues,
    CASE
      WHEN COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = 'rv_50amp'::public.dues_type), 0::numeric) > 0 THEN 'rv_50amp'::text
      WHEN COALESCE(bool_or(dp.dues_type = 'rv_50amp'::public.dues_type AND dp.total = 0), false) AND NOT COALESCE(bool_or(dp.dues_type = 'rv_50amp'::public.dues_type AND dp.total < 0), false) THEN 'rv_50amp'::text
      WHEN COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = 'rv_30amp'::public.dues_type), 0::numeric) > 0 THEN 'rv_30amp'::text
      WHEN COALESCE(bool_or(dp.dues_type = 'rv_30amp'::public.dues_type AND dp.total = 0), false) AND NOT COALESCE(bool_or(dp.dues_type = 'rv_30amp'::public.dues_type AND dp.total < 0), false) THEN 'rv_30amp'::text
      END AS rv_type,
    COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = ANY (ARRAY['base_dues'::public.dues_type, 'standard_dues'::public.dues_type, 'supporter_dues'::public.dues_type, 'patron_dues'::public.dues_type, 'rv_30amp'::public.dues_type, 'rv_50amp'::public.dues_type])), 0::numeric) AS total_paid,
    COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = 'donation'::public.dues_type), 0::numeric) AS total_donations
  FROM public.dues_payments dp
  JOIN public.payments pay ON pay.org_id = dp.org_id AND pay.id = dp.payment_id
  WHERE dp.org_id = ep.org_id
    AND dp.event_id = ep.event_id
    AND dp.user_id = ep.profile_id
    AND pay.payment_status = 'succeeded'
    AND pay.refunded_at IS NULL
    AND dp.refunded = false
) dp_agg ON true
LEFT JOIN LATERAL (
  SELECT count(*) > 0 AS owns_rv_shelter, (array_agg(s.rv_amperage))[1] AS rv_amperage
  FROM public.shelters s
  WHERE s.org_id = ep.org_id
    AND s.event_id = ep.event_id
    AND s.owner_user_id = ep.profile_id
    AND s.shelter_type = ANY (ARRAY['rv'::text, 'trailer'::text])
) s_agg ON true;
