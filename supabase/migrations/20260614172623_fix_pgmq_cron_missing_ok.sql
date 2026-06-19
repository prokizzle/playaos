-- Fix pg_cron queue-worker jobs that called current_setting() without missing_ok=true.
-- When app.settings.supabase_url / app.settings.service_role_key are not configured
-- in the database, every cron tick emitted ERROR: unrecognized configuration parameter.
--
-- Fix: introduce public._invoke_queue_worker() that reads both GUCs with missing_ok=true
-- and returns early (no-op) when either is NULL or empty; reschedule all 8 cron jobs to
-- call this helper instead of inlining the unsafe current_setting() calls.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE OR REPLACE FUNCTION public._invoke_queue_worker(queue_name text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _url text := current_setting('app.settings.supabase_url', true);
  _key text := current_setting('app.settings.service_role_key', true);
BEGIN
  IF _url IS NULL OR _url = '' OR _key IS NULL OR _key = '' THEN
    RETURN;
  END IF;
  PERFORM net.http_post(
    url := _url || '/functions/v1/process-queue',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || _key,
      'Content-Type', 'application/json'
    ),
    body := jsonb_build_object('queue', queue_name)
  );
END;
$$;

REVOKE ALL ON FUNCTION public._invoke_queue_worker(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._invoke_queue_worker(text) TO service_role;

-- Reschedule all queue-worker cron jobs to use the safe helper.
SELECT cron.unschedule('process-email-queue') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'process-email-queue');
SELECT cron.unschedule('process-push-queue') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'process-push-queue');
SELECT cron.unschedule('process-webhook-fx') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'process-webhook-fx');
SELECT cron.unschedule('process-admin-notif') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'process-admin-notif');
SELECT cron.unschedule('process-outbound-webhook') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'process-outbound-webhook');
SELECT cron.unschedule('process-givebutter_refund') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'process-givebutter_refund');
SELECT cron.unschedule('process-givebutter_replay') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'process-givebutter_replay');
SELECT cron.unschedule('process-givebutter_orphan_cleanup') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'process-givebutter_orphan_cleanup');

SELECT cron.schedule('process-email-queue', '* * * * *', $$SELECT public._invoke_queue_worker('email')$$);
SELECT cron.schedule('process-push-queue', '* * * * *', $$SELECT public._invoke_queue_worker('push')$$);
SELECT cron.schedule('process-webhook-fx', '* * * * *', $$SELECT public._invoke_queue_worker('webhook_side_effects')$$);
SELECT cron.schedule('process-admin-notif', '* * * * *', $$SELECT public._invoke_queue_worker('admin_notification')$$);
SELECT cron.schedule('process-outbound-webhook', '* * * * *', $$SELECT public._invoke_queue_worker('outbound_webhook')$$);
SELECT cron.schedule('process-givebutter_refund', '* * * * *', $$SELECT public._invoke_queue_worker('givebutter_refund')$$);
SELECT cron.schedule('process-givebutter_replay', '* * * * *', $$SELECT public._invoke_queue_worker('givebutter_replay')$$);
SELECT cron.schedule('process-givebutter_orphan_cleanup', '* * * * *', $$SELECT public._invoke_queue_worker('givebutter_orphan_cleanup')$$);
