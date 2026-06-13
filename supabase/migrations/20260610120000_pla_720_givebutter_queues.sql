-- Givebutter refund automation pgmq queues (PLA-720 Slices 2-5).
-- Creates the refund / replay / orphan-cleanup queues + DLQs consumed by the
-- process-queue Edge Function (supabase/functions/process-queue/index.ts) and
-- schedules pg_cron pollers. Mirrors 20260528020000_outbound_webhook_queue.sql.
-- Authored but not yet applied; apply with `supabase db push`.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE EXTENSION IF NOT EXISTS pgmq;
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- Create each queue + its DLQ (idempotent: check pgmq.meta before creating).
DO $$
DECLARE
  q text;
  queues text[] := ARRAY[
    'playaos_givebutter_refund_queue',
    'playaos_givebutter_refund_dlq',
    'playaos_givebutter_replay_queue',
    'playaos_givebutter_replay_dlq',
    'playaos_givebutter_orphan_cleanup_queue',
    'playaos_givebutter_orphan_cleanup_dlq'
  ];
BEGIN
  FOREACH q IN ARRAY queues LOOP
    IF NOT EXISTS (SELECT 1 FROM pgmq.meta WHERE queue_name = q) THEN
      PERFORM pgmq.create(q);
    END IF;
  END LOOP;
END $$;

-- pg_cron pollers: invoke the process-queue Edge Function for each logical queue
-- (1-minute minimum on Supabase Free tier). Unschedule first for idempotency.
-- Requires the app.settings.supabase_url / app.settings.service_role_key GUCs
-- documented in 20260326000000_create_pgmq_queues.sql.
DO $$
DECLARE
  logical text;
  logical_queues text[] := ARRAY['givebutter_refund', 'givebutter_replay', 'givebutter_orphan_cleanup'];
  job_name text;
BEGIN
  FOREACH logical IN ARRAY logical_queues LOOP
    job_name := 'process-' || logical;
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = job_name) THEN
      PERFORM cron.unschedule(job_name);
    END IF;
    PERFORM cron.schedule(
      job_name,
      '* * * * *',
      format(
        $cron$SELECT net.http_post(
          url := current_setting('app.settings.supabase_url') || '/functions/v1/process-queue',
          headers := jsonb_build_object(
            'Authorization', 'Bearer ' || current_setting('app.settings.service_role_key'),
            'Content-Type', 'application/json'
          ),
          body := jsonb_build_object('queue', %L)
        )$cron$,
        logical
      )
    );
  END LOOP;
END $$;
