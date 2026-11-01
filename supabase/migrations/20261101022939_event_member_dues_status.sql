-- Member-level financial status for one explicitly selected canonical event.
-- `dues_payments.year` is deliberately ignored: event_id owns the operation.
SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE VIEW public.event_member_dues_status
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
    bool_or(dp.dues_type = ANY (ARRAY['base_dues'::public.dues_type, 'standard_dues'::public.dues_type, 'supporter_dues'::public.dues_type, 'patron_dues'::public.dues_type])) AS has_paid_base_dues,
    bool_or(dp.dues_type = ANY (ARRAY['rv_30amp'::public.dues_type, 'rv_50amp'::public.dues_type])) AS has_paid_rv_dues,
    (array_agg(dp.dues_type::text) FILTER (WHERE dp.dues_type = ANY (ARRAY['rv_30amp'::public.dues_type, 'rv_50amp'::public.dues_type])))[1] AS rv_type,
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

COMMENT ON VIEW public.event_member_dues_status IS
  'Member finance and attendance for the explicit canonical event. Year values on historical payment rows never select the event.';

REVOKE ALL ON public.event_member_dues_status FROM PUBLIC, anon, authenticated;
