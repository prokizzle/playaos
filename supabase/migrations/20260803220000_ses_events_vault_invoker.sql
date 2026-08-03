-- process-ses-events was the second job the June missing_ok reschedule skipped
-- (with document-signing): its cron command inlined current_setting() on the
-- never-configured app.settings GUCs and errored every minute since March.
-- Its target Edge Function had also never been deployed. Both are now fixed:
-- the function is deployed with the shared QUEUE_WORKER_KEY auth gate
-- (ADR-069 §3), and this invoker mirrors _invoke_queue_worker — Vault-backed,
-- loud on missing config, dual headers so migration and function deploy can
-- land in either order.
--
-- Not a _invoke_queue_worker call because that helper posts {queue} to
-- process-queue; this is a different endpoint with an empty body. Two small
-- explicit functions beat one parameterized URL builder in a SECURITY DEFINER.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE OR REPLACE FUNCTION public._invoke_ses_events()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
-- Empty search_path: SECURITY DEFINER + a writable schema in the path invites
-- search-path hijacking. Everything below is schema-qualified.
SET search_path = ''
AS $$
DECLARE
  v_url text;
  v_key text;
  v_req bigint;
BEGIN
  -- LIMIT 1: vault.secrets.name is not unique; a duplicate row must not stop
  -- the job with a "more than one row" error.
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'project_url' LIMIT 1;
  SELECT decrypted_secret INTO v_key FROM vault.decrypted_secrets WHERE name = 'queue_worker_key' LIMIT 1;

  IF nullif(btrim(v_url), '') IS NULL THEN
    RAISE EXCEPTION '_invoke_ses_events: missing Vault secret project_url';
  END IF;
  IF nullif(btrim(v_key), '') IS NULL THEN
    RAISE EXCEPTION '_invoke_ses_events: missing Vault secret queue_worker_key';
  END IF;

  SELECT net.http_post(
    url := v_url || '/functions/v1/process-ses-events',
    headers := jsonb_build_object(
      'apikey', v_key,
      'Authorization', 'Bearer ' || v_key,
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  ) INTO v_req;

  IF v_req IS NULL THEN
    RAISE EXCEPTION '_invoke_ses_events: pg_net did not enqueue the request';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public._invoke_ses_events() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._invoke_ses_events() TO service_role;

SELECT cron.unschedule('process-ses-events')
 WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'process-ses-events');
SELECT cron.schedule('process-ses-events', '* * * * *',
  $$SELECT public._invoke_ses_events()$$);
