-- Migration: Move Vercel Cron jobs to Supabase pg_cron
-- pg_cron and pg_net extensions already enabled from migration 019

-- ============================================================================
-- 1. Stale Bookings Cleanup (daily 3am UTC)
-- Expires confirmed bookings past their end time, reverts applications to invite_sent
-- ============================================================================
CREATE OR REPLACE FUNCTION cron_stale_bookings()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  expired_count integer;
  reverted_count integer;
BEGIN
  -- Expire confirmed bookings past their end time
  WITH expired AS (
    UPDATE interview_bookings
    SET status = 'expired'
    WHERE status = 'confirmed' AND ends_at < now()
    RETURNING application_id
  ),
  -- Revert applications from interview_scheduled to invite_sent
  reverted AS (
    UPDATE applications
    SET status = 'invite_sent'
    WHERE id IN (SELECT application_id FROM expired)
      AND status = 'interview_scheduled'
    RETURNING id
  )
  SELECT
    (SELECT count(*) FROM expired),
    (SELECT count(*) FROM reverted)
  INTO expired_count, reverted_count;

  RAISE LOG 'cron:stale-bookings: completed (% expired, % reverted)', expired_count, reverted_count;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'cron:stale-bookings FAILED: % (SQLSTATE: %)', SQLERRM, SQLSTATE;
  RAISE;
END;
$$;

-- ============================================================================
-- 2. Draft Application Cleanup (daily 2am UTC)
-- Deletes draft applications abandoned for 30+ days
-- ============================================================================
CREATE OR REPLACE FUNCTION cron_draft_cleanup()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  deleted_count integer;
  deleted_ids uuid[];
  deleted_user_ids uuid[];
BEGIN
  WITH deleted AS (
    DELETE FROM applications
    WHERE status = 'draft'
      AND updated_at < now() - interval '30 days'
    RETURNING id, user_id
  )
  SELECT count(*), array_agg(id), array_agg(user_id)
  INTO deleted_count, deleted_ids, deleted_user_ids
  FROM deleted;

  RAISE LOG 'cron:draft-cleanup: completed (% stale drafts deleted)', deleted_count;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'cron:draft-cleanup FAILED: % (SQLSTATE: %)', SQLERRM, SQLSTATE;
  RAISE;
END;
$$;

-- ============================================================================
-- 3. Application Audit (daily 4am UTC)
-- Detects applications stuck in interview_scheduled with no future booking
-- ============================================================================
CREATE OR REPLACE FUNCTION cron_application_audit()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  desync_count integer;
BEGIN
  SELECT count(*) INTO desync_count
  FROM applications a
  WHERE a.status = 'interview_scheduled'
    AND NOT EXISTS (
      SELECT 1 FROM interview_bookings ib
      WHERE ib.application_id = a.id
        AND ib.status = 'confirmed'
        AND ib.ends_at > now()
    );

  IF desync_count > 0 THEN
    RAISE WARNING 'cron:application-audit: % desync''d applications (interview_scheduled with no future booking)', desync_count;
  END IF;

  RAISE LOG 'cron:application-audit: completed (% desync''d)', desync_count;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'cron:application-audit FAILED: % (SQLSTATE: %)', SQLERRM, SQLSTATE;
  RAISE;
END;
$$;

-- ============================================================================
-- 4. Webhook Failure Alerts (every 6 hours)
-- Scans webhook_logs for recent failures and logs a digest
-- ============================================================================
CREATE OR REPLACE FUNCTION cron_webhook_alerts()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  failure_count integer;
BEGIN
  SELECT count(*) INTO failure_count
  FROM webhook_logs
  WHERE processing_status = 'failed'
    AND created_at >= now() - interval '6 hours';

  IF failure_count > 0 THEN
    RAISE WARNING 'cron:webhook-alerts: % webhook failures in last 6h', failure_count;
  END IF;

  RAISE LOG 'cron:webhook-alerts: completed (% failures in last 6h)', failure_count;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'cron:webhook-alerts FAILED: % (SQLSTATE: %)', SQLERRM, SQLSTATE;
  RAISE;
END;
$$;

-- ============================================================================
-- 5. Token Expiry Check (daily 6am UTC)
-- Calls Edge Function to refresh Google OAuth tokens expiring within 48h
-- ============================================================================
-- NOTE: Requires app.settings.supabase_url and app.settings.service_role_key
-- to be configured (see migration 019 for setup instructions).

-- Validate required settings are configured
DO $$
BEGIN
  IF current_setting('app.settings.supabase_url', true) IS NULL THEN
    RAISE WARNING 'app.settings.supabase_url is not configured -- cron-token-expiry will fail at runtime';
  END IF;
  IF current_setting('app.settings.service_role_key', true) IS NULL THEN
    RAISE WARNING 'app.settings.service_role_key is not configured -- cron-token-expiry will fail at runtime';
  END IF;
END;
$$;

-- ============================================================================
-- Schedule all cron jobs (idempotent: unschedule first)
-- ============================================================================
SELECT cron.unschedule('cron-stale-bookings') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cron-stale-bookings');
SELECT cron.unschedule('cron-draft-cleanup') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cron-draft-cleanup');
SELECT cron.unschedule('cron-application-audit') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cron-application-audit');
SELECT cron.unschedule('cron-webhook-alerts') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cron-webhook-alerts');
SELECT cron.unschedule('cron-token-expiry') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cron-token-expiry');

-- Pure SQL jobs
SELECT cron.schedule('cron-stale-bookings', '0 3 * * *', $$SELECT cron_stale_bookings()$$);
SELECT cron.schedule('cron-draft-cleanup', '0 2 * * *', $$SELECT cron_draft_cleanup()$$);
SELECT cron.schedule('cron-application-audit', '0 4 * * *', $$SELECT cron_application_audit()$$);
SELECT cron.schedule('cron-webhook-alerts', '0 */6 * * *', $$SELECT cron_webhook_alerts()$$);

-- Edge Function job (token-expiry needs Google OAuth HTTP calls)
SELECT cron.schedule('cron-token-expiry', '0 6 * * *',
  $$SELECT net.http_post(
    url := current_setting('app.settings.supabase_url', true) || '/functions/v1/cron-token-expiry',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || current_setting('app.settings.service_role_key', true),
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  )$$
);

-- Restrict function execution to service_role
REVOKE ALL ON FUNCTION cron_stale_bookings() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cron_stale_bookings() TO service_role;
REVOKE ALL ON FUNCTION cron_draft_cleanup() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cron_draft_cleanup() TO service_role;
REVOKE ALL ON FUNCTION cron_application_audit() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cron_application_audit() TO service_role;
REVOKE ALL ON FUNCTION cron_webhook_alerts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cron_webhook_alerts() TO service_role;
