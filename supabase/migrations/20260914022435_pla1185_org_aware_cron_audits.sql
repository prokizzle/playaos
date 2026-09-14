-- PLA-1185: report the application-audit and webhook-alert cron jobs per camp.
--
-- Both functions (20260327000000_migrate_cron_to_pg_cron.sql) counted across
-- every org and raised one global WARNING. On a multi-camp platform that number
-- says something is wrong but not where, so nobody can act on it. Waffles ran
-- the same checks for a single camp, where a global count was enough.
--
-- Behaviour stays log-only: RAISE WARNING into the Postgres log, same channel as
-- before. No email, no queue, no HTTP call. Waffles also sent a digest email and
-- a Sentry event, so parity stays reduced until PLA-1218 routes these warnings.
-- The existing cron.schedule entries call these functions by name, so the
-- schedules are untouched.
--
-- search_path is now '' and every relation and function is schema-qualified.
-- Both functions re-raise after logging, so an unqualified name that failed to
-- resolve would turn a daily run into a failed one. Keep the qualification when
-- editing.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

-- ============================================================================
-- Application audit (daily 04:00 UTC): applications stuck in
-- interview_scheduled with no confirmed future booking, one WARNING per camp.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.cron_application_audit()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  camp record;
  desync_count integer := 0;
BEGIN
  FOR camp IN
    SELECT a.org_id,
           o.slug,
           pg_catalog.count(*)::integer AS stuck
    FROM public.applications a
    JOIN public.organizations o ON o.id = a.org_id
    WHERE a.status = 'interview_scheduled'
      AND NOT EXISTS (
        SELECT 1 FROM public.interview_bookings ib
        WHERE ib.application_id = a.id
          -- A booking recorded under another org does not satisfy this camp's
          -- application; count it as desync'd rather than hide it. This is
          -- stricter than the original, which accepted a booking from any org.
          AND ib.org_id = a.org_id
          AND ib.status = 'confirmed'
          AND ib.ends_at > pg_catalog.now()
      )
    GROUP BY a.org_id, o.slug
    ORDER BY 2, 1
  LOOP
    RAISE WARNING 'cron:application-audit: camp % (org %): % desync''d applications (interview_scheduled with no future booking)',
      camp.slug, camp.org_id, camp.stuck;
    desync_count := desync_count + camp.stuck;
  END LOOP;

  RAISE LOG 'cron:application-audit: completed (% desync''d)', desync_count;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'cron:application-audit FAILED: % (SQLSTATE: %)', SQLERRM, SQLSTATE;
  RAISE;
END;
$$;

-- ============================================================================
-- Webhook failure alerts (every 6 hours): failed webhook_logs in the last 6h,
-- one WARNING per camp and provider.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.cron_webhook_alerts()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  bucket record;
  failure_count integer := 0;
BEGIN
  FOR bucket IN
    SELECT w.org_id,
           o.slug,
           w.provider,
           pg_catalog.count(*)::integer AS failures
    FROM public.webhook_logs w
    JOIN public.organizations o ON o.id = w.org_id
    WHERE w.processing_status = 'failed'
      AND w.created_at >= pg_catalog.now() - interval '6 hours'
    GROUP BY w.org_id, o.slug, w.provider
    ORDER BY 2, 3
  LOOP
    RAISE WARNING 'cron:webhook-alerts: camp % (org %): % % webhook failures in last 6h',
      bucket.slug, bucket.org_id, bucket.failures, bucket.provider;
    failure_count := failure_count + bucket.failures;
  END LOOP;

  RAISE LOG 'cron:webhook-alerts: completed (% failures in last 6h)', failure_count;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'cron:webhook-alerts FAILED: % (SQLSTATE: %)', SQLERRM, SQLSTATE;
  RAISE;
END;
$$;

-- The baseline schema (20260420072325_remote_schema.sql) granted EXECUTE to anon
-- and authenticated explicitly, so revoking from PUBLIC alone would leave both
-- callable over PostgREST RPC. pg_cron runs them as the owner.
REVOKE ALL ON FUNCTION public.cron_application_audit() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cron_application_audit() TO service_role;

REVOKE ALL ON FUNCTION public.cron_webhook_alerts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cron_webhook_alerts() TO service_role;
