-- Outbound webhook delivery queue (PLA-651 / PLA-484 Slice 2).
-- pgmq queue + DLQ for the outbound webhook delivery worker (ADR-025).
-- Mirrors the 20260326000000_create_pgmq_queues.sql pattern.
-- Authored but not yet applied; apply with `supabase db push`.

CREATE EXTENSION IF NOT EXISTS pgmq;
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- Create queue + DLQ (idempotent: check pgmq.meta before creating)
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pgmq.meta WHERE queue_name = 'playaos_outbound_webhook_queue') THEN
    PERFORM pgmq.create('playaos_outbound_webhook_queue');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pgmq.meta WHERE queue_name = 'playaos_outbound_webhook_dlq') THEN
    PERFORM pgmq.create('playaos_outbound_webhook_dlq');
  END IF;
END $$;

-- pg_cron schedule: invoke the process-queue Edge Function for this queue.
-- (1-minute minimum on Supabase Free tier.) Unschedule first for idempotency.
-- Requires the app.settings.supabase_url / app.settings.service_role_key GUCs
-- documented in 20260326000000_create_pgmq_queues.sql.
SELECT cron.unschedule('process-outbound-webhook') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'process-outbound-webhook');

SELECT cron.schedule(
  'process-outbound-webhook',
  '* * * * *',
  $$SELECT net.http_post(
    url := current_setting('app.settings.supabase_url') || '/functions/v1/process-queue',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || current_setting('app.settings.service_role_key'),
      'Content-Type', 'application/json'
    ),
    body := '{"queue": "outbound_webhook"}'::jsonb
  )$$
);
