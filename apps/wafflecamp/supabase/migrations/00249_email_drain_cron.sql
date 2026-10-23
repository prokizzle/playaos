-- Migration: Email drain cron + queue read/delete helpers
-- Switches the email pipeline from the non-existent "Queue Worker" push model
-- to a pull-based model: a pg_cron job triggers the email-drain edge function
-- every minute, which reads and processes messages itself.
--
-- Prerequisites (one-time, before applying this migration):
--
--   1. Set CRON_SECRET as a Supabase Function secret (same value as Vercel CRON_SECRET):
--        supabase secrets set CRON_SECRET=<your-secret>
--
--   2. Store secrets in Vault so pg_cron can read them at runtime:
--        SELECT vault.create_secret('<your-secret>', 'cron_secret');
--        SELECT vault.create_secret('https://<project-ref>.supabase.co', 'supabase_url');
--
--   3. Deploy the updated email-drain edge function:
--        supabase functions deploy email-drain

-- ---------------------------------------------------------------------------
-- RPC helpers for the edge function to read and delete queue messages.
-- Service-role-only to prevent client-side queue manipulation.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.email_queue_read(n integer DEFAULT 5)
RETURNS SETOF pgmq.message_record
LANGUAGE sql
SECURITY DEFINER
SET search_path = pgmq, public
AS $$
  -- VT of 90s: worst-case run is 5 × (600ms delay + 10s timeout) ≈ 53s; 90s gives headroom
  -- without being so long that a crash leaves messages invisible for too long.
  SELECT * FROM pgmq.read('email_send', 90, n);
$$;

REVOKE ALL ON FUNCTION public.email_queue_read(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.email_queue_read(integer) TO service_role;

CREATE OR REPLACE FUNCTION public.email_queue_delete(msg_id bigint)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = pgmq, public
AS $$
  SELECT pgmq.delete('email_send', msg_id);
$$;

REVOKE ALL ON FUNCTION public.email_queue_delete(bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.email_queue_delete(bigint) TO service_role;

-- Enable extensions if not already enabled
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_cron;

-- Unschedule any existing job with the same name for idempotency
SELECT cron.unschedule('email-drain-worker')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'email-drain-worker');

-- ---------------------------------------------------------------------------
-- pg_cron job: invoke email-drain every minute
-- Reads both CRON_SECRET and SUPABASE_URL from Vault at runtime so neither
-- is hardcoded (safe for local/staging/prod).
-- ---------------------------------------------------------------------------

SELECT cron.schedule(
  'email-drain-worker',
  '* * * * *',
  $$
  DO $job$
  DECLARE
    supabase_url text := (
      SELECT decrypted_secret
      FROM   vault.decrypted_secrets
      WHERE  name = 'supabase_url'
      LIMIT  1
    );
    cron_secret  text := (
      SELECT decrypted_secret
      FROM   vault.decrypted_secrets
      WHERE  name = 'cron_secret'
      LIMIT  1
    );
  BEGIN
    IF supabase_url IS NULL OR cron_secret IS NULL THEN
      RAISE WARNING 'email-drain-worker: supabase_url or cron_secret not set in Vault — skipping';
      RETURN;
    END IF;

    PERFORM net.http_post(
      url              := supabase_url || '/functions/v1/email-drain',
      headers          := jsonb_build_object(
                            'Content-Type',  'application/json',
                            'Authorization', 'Bearer ' || cron_secret
                          ),
      body             := '{}'::jsonb,
      timeout_milliseconds := 55000
    );
  END $job$;
  $$
);
