-- Durable, opt-in custom-audience preparation. Existing broadcasts remain outside the worker.
SET lock_timeout = '2s';
SET statement_timeout = '20s';
-- Avoid a table scan while the nullable-column ALTER holds its initial lock.
-- New rows/updates are checked immediately; validate existing rows in the companion migration.
ALTER TABLE public.email_broadcasts
  ADD COLUMN preparation_status text,
  ADD COLUMN preparation_data jsonb,
  ADD COLUMN preparation_error text,
  ADD CONSTRAINT email_broadcasts_preparation_status_check CHECK (
    preparation_status IS NULL OR preparation_status IN ('queued','preparing','ready','send_pending','sent','failed','uncertain')
  ) NOT VALID,
  ADD CONSTRAINT email_broadcasts_preparation_data_check CHECK (
    preparation_data IS NULL OR jsonb_typeof(preparation_data) = 'object'
  ) NOT VALID;
ALTER TABLE public.email_broadcast_recipients ADD COLUMN prepared_at timestamptz;
-- Existing idx_email_broadcast_recipients_broadcast bounds each batch to this broadcast.
SELECT pgmq.create('playaos_broadcast_preparation_queue');
SELECT pgmq.create('playaos_broadcast_preparation_dlq');

-- Dedicated aliases avoid arming unrelated scheduled jobs when shared dispatch credentials are absent.
-- Both aliases must be configured together; otherwise reuse an already configured shared pair.
CREATE FUNCTION public.get_broadcast_job_dispatch_config()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_url text; v_key text;
BEGIN
  SELECT pg_catalog.btrim(decrypted_secret, E' \t\r\n') INTO v_url FROM vault.decrypted_secrets
    WHERE name = 'broadcast_job_api_url' ORDER BY created_at DESC LIMIT 1;
  SELECT pg_catalog.btrim(decrypted_secret, E' \t\r\n') INTO v_key FROM vault.decrypted_secrets
    WHERE name = 'broadcast_job_dispatch_key' ORDER BY created_at DESC LIMIT 1;
  IF v_url IS NULL AND v_key IS NULL THEN
    SELECT pg_catalog.btrim(decrypted_secret, E' \t\r\n') INTO v_url FROM vault.decrypted_secrets
      WHERE name = 'api_base_url' ORDER BY created_at DESC LIMIT 1;
    SELECT pg_catalog.btrim(decrypted_secret, E' \t\r\n') INTO v_key FROM vault.decrypted_secrets
      WHERE name = 'scheduled_jobs_key' ORDER BY created_at DESC LIMIT 1;
  END IF;
  IF v_url IS NULL OR btrim(v_url) = '' OR v_key IS NULL OR length(v_key) < 32 THEN
    RAISE EXCEPTION 'Broadcast job dispatcher configuration is missing';
  END IF;
  RETURN jsonb_build_object('apiBaseUrl', v_url, 'key', v_key);
END;
$$;
REVOKE ALL ON FUNCTION public.get_broadcast_job_dispatch_config() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_broadcast_job_dispatch_config() TO service_role;
-- Reject submissions while the deliberately dormant dispatcher is not configured/enabled.
CREATE FUNCTION public.is_broadcast_preparation_enabled()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'process-broadcast_preparation' AND active) THEN
    RETURN false;
  END IF;
  PERFORM public.get_broadcast_job_dispatch_config();
  RETURN true;
EXCEPTION WHEN raise_exception THEN
  RETURN false;
END;
$$;
REVOKE ALL ON FUNCTION public.is_broadcast_preparation_enabled() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_broadcast_preparation_enabled() TO service_role;

-- Register the existing pg_cron invoker path without activating it. schedule + disable happen
-- in the same DO transaction, so an active job can never be visible between those calls.
DO $$
DECLARE v_job_id bigint;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'process-broadcast_preparation') THEN
    SELECT cron.schedule('process-broadcast_preparation', '* * * * *',
      $command$SELECT public._invoke_queue_worker('broadcast_preparation')$command$) INTO v_job_id;
    PERFORM cron.alter_job(v_job_id, active := false);
  END IF;
END;
$$;
-- No job, credential value, or old pending broadcast is activated by this migration.
