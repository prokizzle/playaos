-- Replace annual current-year inference with explicit event participation and signatures.
SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE VIEW public.event_liability_alerts
WITH (security_invoker = true)
AS
SELECT
  p.org_id,
  p.event_id,
  p.profile_id,
  profile.name,
  profile.email,
  profile.phone,
  p.arrival_date,
  p.arrival_date - event_today.today AS days_until_arrival,
  CASE
    WHEN p.arrival_date = event_today.today THEN 'arriving_today'::text
    WHEN p.arrival_date = event_today.today + 1 THEN 'arriving_tomorrow'::text
    ELSE 'arriving_soon'::text
  END AS urgency,
  missing.unsigned_documents
FROM public.event_participations p
JOIN public.profiles profile ON profile.org_id = p.org_id AND profile.id = p.profile_id
JOIN public.events e ON e.org_id = p.org_id AND e.id = p.event_id
CROSS JOIN LATERAL (
  SELECT (CURRENT_TIMESTAMP AT TIME ZONE e.timezone)::date AS today
) event_today
CROSS JOIN LATERAL (
  SELECT array_agg(d.name ORDER BY d.name) AS unsigned_documents
  FROM public.documents d
  WHERE d.org_id = p.org_id
    AND d.event_id = p.event_id
    AND d.document_type IN ('required', 'waiver')
    AND d.is_active = true
    AND d.published_at IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM public.document_signatures ds
      WHERE ds.org_id = d.org_id
        AND ds.event_id = p.event_id
        AND ds.document_id = d.id
        AND (
          ds.user_id = p.profile_id
          OR (
            ds.user_id IS NULL
            AND EXISTS (
              SELECT 1
              FROM public.applications a
              WHERE a.id = ds.application_id
                AND a.org_id = p.org_id
                AND a.event_id = p.event_id
                AND a.user_id = p.profile_id
            )
          )
        )
    )
) missing
WHERE p.status = 'confirmed'
  AND p.attendance_response = 'attending'
  AND p.arrival_date BETWEEN event_today.today AND event_today.today + 2
  AND cardinality(missing.unsigned_documents) > 0;

REVOKE ALL ON public.event_liability_alerts FROM PUBLIC, anon, authenticated, rls_client;
GRANT SELECT ON public.event_liability_alerts TO service_role;

COMMENT ON VIEW public.event_liability_alerts IS
  'Server-only alerts for confirmed attendees arriving within two days with unsigned required documents for that exact event.';
