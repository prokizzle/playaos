-- Queue workers never ran in production: _invoke_queue_worker() read the
-- app.settings.supabase_url / app.settings.service_role_key GUCs, which were
-- never configured on the hosted database (the March queue migration assumed
-- "on Supabase hosted, these are typically pre-configured" — they are not).
-- The June missing_ok fix (20260614172623) then made the helper RETURN
-- silently when they were unset, so every cron tick reported "succeeded"
-- while no pgmq queue was ever consumed — for four months (702k job runs).
--
-- This replaces the GUC read with Supabase Vault (the current documented
-- pattern; see docs/decisions/069-queue-worker-vault-and-loud-failure.md) and
-- inverts the failure mode: missing configuration now RAISEs, so it lands in
-- cron.job_run_details as a failure instead of masquerading as success.
--
-- Required operational state (NOT in this migration — secrets never go in
-- git): two Vault rows, created once per environment:
--   select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
--   select vault.create_secret('<key>', 'queue_worker_key');
-- and the matching Edge Function secret QUEUE_WORKER_KEY set to the same
-- <key> value (supabase secrets set), which process-queue compares against.
-- Until the Vault rows exist, every worker tick fails loudly in
-- cron.job_run_details — that is the point. A missing/mismatched Edge secret
-- is one step less visible: pg_net is async, so the resulting 401 lands in
-- net._http_response rather than the cron run itself.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE OR REPLACE FUNCTION public._invoke_queue_worker(queue_name text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
-- Empty search_path: SECURITY DEFINER + a writable schema (public) in the
-- path invites search-path hijacking. Everything below is schema-qualified;
-- pg_catalog resolves implicitly.
SET search_path = ''
AS $$
DECLARE
  v_url text;
  v_key text;
  v_req bigint;
BEGIN
  -- LIMIT 1: vault.secrets.name is not unique; a duplicate row must not turn
  -- SELECT INTO into a "more than one row" error that stops every queue.
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'project_url' LIMIT 1;
  SELECT decrypted_secret INTO v_key FROM vault.decrypted_secrets WHERE name = 'queue_worker_key' LIMIT 1;

  IF nullif(btrim(v_url), '') IS NULL THEN
    RAISE EXCEPTION '_invoke_queue_worker(%): missing Vault secret project_url', queue_name;
  END IF;
  IF nullif(btrim(v_key), '') IS NULL THEN
    RAISE EXCEPTION '_invoke_queue_worker(%): missing Vault secret queue_worker_key', queue_name;
  END IF;

  SELECT net.http_post(
    url := v_url || '/functions/v1/process-queue',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || v_key,
      'Content-Type', 'application/json'
    ),
    body := jsonb_build_object('queue', queue_name),
    timeout_milliseconds := 30000
  ) INTO v_req;

  -- pg_net is asynchronous: a non-null id proves the request was enqueued,
  -- not that the Edge Function succeeded. Delivery status lands in
  -- net._http_response; end-to-end health is what cron_bm_sync_alerts watches.
  IF v_req IS NULL THEN
    RAISE EXCEPTION '_invoke_queue_worker(%): pg_net did not enqueue the request', queue_name;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public._invoke_queue_worker(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._invoke_queue_worker(text) TO service_role;

-- The June reschedule moved 8 of the 10 worker jobs onto the helper and
-- missed this one, leaving it inlining current_setting() WITHOUT missing_ok —
-- which is why it errored loudly every minute (the only honest signal left).
SELECT cron.unschedule('process-document-signing')
 WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'process-document-signing');
SELECT cron.schedule('process-document-signing', '* * * * *',
  $$SELECT public._invoke_queue_worker('document_signing')$$);
