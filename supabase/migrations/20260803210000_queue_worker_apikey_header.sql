-- Phase 2 of ADR-069: carry the queue-worker credential in the `apikey`
-- header instead of `Authorization: Bearer`.
--
-- Why: the Bearer form only worked because the shared value happened to be a
-- legacy service_role JWT the gateway could verify — legacy JWTs retire at the
-- end of 2026. With process-queue's verify_jwt disabled (config.toml) and the
-- function comparing `apikey` against its QUEUE_WORKER_KEY secret, the value
-- becomes an opaque shared secret with no key-class dependency: rotating it is
-- one vault.secrets update plus one `supabase secrets set`, no JWT involved.
--
-- Ordering: Edge Function deploys are manual while migrations auto-apply on
-- merge (ADR-069 §4), so this sender carries BOTH headers — `apikey` for the
-- new check and `Authorization: Bearer` for any environment still running the
-- Bearer-only function build. Either side can deploy first; nothing 401s.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE OR REPLACE FUNCTION public._invoke_queue_worker(queue_name text)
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
  -- every queue with a "more than one row" error.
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
      'apikey', v_key,
      'Authorization', 'Bearer ' || v_key,
      'Content-Type', 'application/json'
    ),
    body := jsonb_build_object('queue', queue_name),
    timeout_milliseconds := 30000
  ) INTO v_req;

  IF v_req IS NULL THEN
    RAISE EXCEPTION '_invoke_queue_worker(%): pg_net did not enqueue the request', queue_name;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public._invoke_queue_worker(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._invoke_queue_worker(text) TO service_role;
