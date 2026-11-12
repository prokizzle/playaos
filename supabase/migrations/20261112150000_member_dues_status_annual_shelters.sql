SET lock_timeout = '2s';
SET statement_timeout = '20s';

-- playa-0i3qp.11.123: member_dues_status counts annual RV shelters only.
--
-- 20261111210000 made the view's dues lines annual (dp.event_id IS NULL) but left s_agg counting
-- every RV or trailer shelter of the year, so an event's shelter stamped with the active year set
-- owns_rv_shelter (and rv_amperage) on the annual row. Annual readers that show it: the admin
-- shelters RV-dues badge, the annual sheet export, the annual Resend contact sync and the
-- GET /api/v1/dues annual arm. The annual gate (gates/server.ts) and getAnnualMemberDuesStatus
-- already read event-less shelters only.
--
-- Prod 2026-11-12: every selectable year has an event, so no reader takes the annual arm; read
-- annually, wafflecamp would show 15 and brc-pickleball-club 1 event shelter owner as RV owners.
--
-- The view's text is 20261111210000's with one added predicate. Same columns, order and types, so
-- CREATE OR REPLACE keeps the grants (service_role only); WITH (security_invoker = true) is restated
-- because CREATE OR REPLACE VIEW resets options the statement does not list.
--
-- Guard: the view exists, is security_invoker, and its s_agg has no event filter yet. Post-check:
-- the predicate is present, security_invoker is still on, and anon, authenticated and rls_client
-- hold no privilege on the view.
--
-- Rollback (hand-run): restate 20261111210000's member_dues_status definition.

DO $$
DECLARE
  rel regclass := to_regclass('public.member_dues_status');
  body text;
BEGIN
  IF rel IS NULL THEN
    RAISE EXCEPTION 'public.member_dues_status does not exist';
  END IF;
  IF NOT coalesce((SELECT 'security_invoker=true' = ANY (reloptions) FROM pg_class WHERE oid = rel), false) THEN
    RAISE EXCEPTION 'public.member_dues_status is not security_invoker';
  END IF;
  body := pg_get_viewdef(rel);
  IF position('dp.event_id IS NULL' IN body) = 0 THEN
    RAISE EXCEPTION 'member_dues_status predates 20261111210000 (no annual dues-line filter)';
  END IF;
  IF position('s.event_id IS NULL' IN body) > 0 THEN
    RAISE EXCEPTION 'member_dues_status s_agg already filters event shelters';
  END IF;
END
$$;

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
    -- Annual shelters only (ADR-132), as the annual dues lines above and get_amount_owed; an
    -- event's shelters are event_member_dues_status's (playa-0i3qp.11.123).
    AND s.event_id IS NULL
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

DO $$
DECLARE
  rel regclass := 'public.member_dues_status'::regclass;
  body text := pg_get_viewdef('public.member_dues_status'::regclass);
  role_name text;
BEGIN
  IF position('s.event_id IS NULL' IN body) = 0 OR position('dp.event_id IS NULL' IN body) = 0 THEN
    RAISE EXCEPTION 'member_dues_status lost an annual-only predicate';
  END IF;
  IF NOT coalesce((SELECT 'security_invoker=true' = ANY (reloptions) FROM pg_class WHERE oid = rel), false) THEN
    RAISE EXCEPTION 'member_dues_status lost security_invoker';
  END IF;
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'rls_client'] LOOP
    IF has_table_privilege(role_name, rel, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') THEN
      RAISE EXCEPTION '% holds a privilege on member_dues_status', role_name;
    END IF;
  END LOOP;
END
$$;
