-- Reconstructed from prod (applied 2026-05-15 06:43 UTC, function pulled via
-- pg_get_functiondef). The original migration was applied directly to the
-- remote DB without being committed to this repo — restoring the file here
-- so `supabase db push` sees a complete history and pending migrations apply.

CREATE OR REPLACE FUNCTION public.get_next_interviewer()
 RETURNS uuid
 LANGUAGE sql
 STABLE
AS $function$
  SELECT p.id
  FROM profiles p
  LEFT JOIN applications a
    ON a.assigned_interviewer_id = p.id
   AND a.year::numeric = EXTRACT(year FROM CURRENT_DATE)
  WHERE p.role = 'admin'
    AND p.org_id = public.current_org_id()
  GROUP BY p.id
  ORDER BY
    count(a.id) FILTER (WHERE a.status = ANY (ARRAY['invite_sent', 'interview_scheduled'])) ASC,
    max(a.reviewed_at) ASC NULLS FIRST
  LIMIT 1;
$function$;
