SET lock_timeout = '2s';
SET statement_timeout = '20s';

-- PLA-1343: expose has_logged_in on member_dues_status.
--
-- The camp engagement report segments members by whether they have ever signed
-- in. auth.users is not directly readable from a view, so a SECURITY DEFINER
-- helper (matching the existing get_auth_metadata pattern) exposes just the
-- boolean. CREATE OR REPLACE VIEW appends has_logged_in to the END of the
-- column list, leaving the existing 14 columns untouched.

CREATE OR REPLACE FUNCTION public.has_user_logged_in(uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT (last_sign_in_at IS NOT NULL)
  FROM auth.users
  WHERE id = uid;
$$;

-- Boolean oracle only, but keep it off PUBLIC like get_auth_metadata; the view
-- runs it as its owner regardless.
REVOKE ALL ON FUNCTION public.has_user_logged_in(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_user_logged_in(uuid) TO service_role;

CREATE OR REPLACE VIEW "public"."member_dues_status" AS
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
  -- New trailing column: whether the member has ever signed in.
  COALESCE(public.has_user_logged_in(p.id), false) AS has_logged_in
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
    bool_or(dp.dues_type = ANY (ARRAY['base_dues'::dues_type, 'standard_dues'::dues_type, 'supporter_dues'::dues_type, 'patron_dues'::dues_type])) AS has_paid_base_dues,
    bool_or(dp.dues_type = ANY (ARRAY['rv_30amp'::dues_type, 'rv_50amp'::dues_type])) AS has_paid_rv_dues,
    (array_agg(dp.dues_type::text) FILTER (WHERE dp.dues_type = ANY (ARRAY['rv_30amp'::dues_type, 'rv_50amp'::dues_type])))[1] AS rv_type,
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

GRANT ALL ON TABLE "public"."member_dues_status" TO "anon", "authenticated", "service_role";
