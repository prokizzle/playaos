-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS pgmq;
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- Create main queues
SELECT pgmq.create('playaos_email_queue');
SELECT pgmq.create('playaos_push_queue');
SELECT pgmq.create('playaos_webhook_side_effects_queue');
SELECT pgmq.create('playaos_admin_notification_queue');
SELECT pgmq.create('playaos_analytics_queue');

-- Create dead letter queues
SELECT pgmq.create('playaos_email_dlq');
SELECT pgmq.create('playaos_push_dlq');
SELECT pgmq.create('playaos_webhook_side_effects_dlq');
SELECT pgmq.create('playaos_admin_notification_dlq');
SELECT pgmq.create('playaos_analytics_dlq');

-- RPC wrapper for enqueue (callable from supabase-js .rpc())
CREATE OR REPLACE FUNCTION pgmq_send(queue_name text, message jsonb)
RETURNS bigint
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT pgmq.send(queue_name, message);
$$;
ALTER FUNCTION pgmq_send(text, jsonb) SET search_path = pgmq, public;
REVOKE ALL ON FUNCTION pgmq_send(text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pgmq_send(text, jsonb) TO service_role;

-- RPC wrapper for read (used by Edge Function consumers)
CREATE OR REPLACE FUNCTION pgmq_read(queue_name text, vt integer, qty integer)
RETURNS SETOF pgmq.message_record
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT * FROM pgmq.read(queue_name, vt, qty);
$$;
ALTER FUNCTION pgmq_read(text, integer, integer) SET search_path = pgmq, public;
REVOKE ALL ON FUNCTION pgmq_read(text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pgmq_read(text, integer, integer) TO service_role;

-- RPC wrapper for delete
CREATE OR REPLACE FUNCTION pgmq_delete(queue_name text, msg_id bigint)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT pgmq.delete(queue_name, msg_id);
$$;
ALTER FUNCTION pgmq_delete(text, bigint) SET search_path = pgmq, public;
REVOKE ALL ON FUNCTION pgmq_delete(text, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pgmq_delete(text, bigint) TO service_role;

-- RPC wrapper for metrics
CREATE OR REPLACE FUNCTION pgmq_metrics(queue_name text)
RETURNS TABLE(
  queue_name text,
  queue_length bigint,
  newest_msg_age_sec integer,
  oldest_msg_age_sec integer,
  total_messages bigint
)
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT * FROM pgmq.metrics(queue_name);
$$;
ALTER FUNCTION pgmq_metrics(text) SET search_path = pgmq, public;
REVOKE ALL ON FUNCTION pgmq_metrics(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pgmq_metrics(text) TO service_role;

-- RPC wrapper for metrics_all
CREATE OR REPLACE FUNCTION pgmq_metrics_all()
RETURNS TABLE(
  queue_name text,
  queue_length bigint,
  newest_msg_age_sec integer,
  oldest_msg_age_sec integer,
  total_messages bigint
)
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT * FROM pgmq.metrics_all();
$$;
ALTER FUNCTION pgmq_metrics_all() SET search_path = pgmq, public;
REVOKE ALL ON FUNCTION pgmq_metrics_all() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pgmq_metrics_all() TO service_role;

-- Analytics consumer function (pg_cron + plpgsql, no Edge Function)
CREATE OR REPLACE FUNCTION process_analytics_queue()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pgmq, public
AS $$
DECLARE
  msg RECORD;
BEGIN
  FOR msg IN SELECT * FROM pgmq.read('playaos_analytics_queue', 30, 10)
  LOOP
    BEGIN
      -- Analytics processing is best-effort. Delete on read.
      -- Full pg_net.http_post integration will be wired when
      -- PostHog/Segment endpoints are configured.
      PERFORM pgmq.delete('playaos_analytics_queue', msg.msg_id);
    EXCEPTION WHEN OTHERS THEN
      DECLARE
        payload jsonb := msg.message;
        retry_count integer := COALESCE(msg.read_ct, 0);
      BEGIN
        IF retry_count >= 3 THEN
          PERFORM pgmq.send('playaos_analytics_dlq',
            payload || jsonb_build_object('retryCount', retry_count, 'error', SQLERRM));
          PERFORM pgmq.delete('playaos_analytics_queue', msg.msg_id);
        END IF;
      END;
    END;
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION process_analytics_queue() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION process_analytics_queue() TO service_role;

-- pg_cron schedules (1-minute minimum on Supabase Free tier)
-- NOTE: pg_cron schedules require these custom GUCs to be set in the database:
--   ALTER DATABASE postgres SET app.settings.supabase_url = 'https://<project-ref>.supabase.co';
--   ALTER DATABASE postgres SET app.settings.service_role_key = '<service-role-key>';
-- These must be configured before the cron schedules will execute successfully.
-- On Supabase hosted, these are typically pre-configured. For self-hosted, set them manually.
SELECT cron.schedule(
  'process-email-queue',
  '* * * * *',
  $$SELECT net.http_post(
    url := current_setting('app.settings.supabase_url') || '/functions/v1/process-queue',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || current_setting('app.settings.service_role_key'),
      'Content-Type', 'application/json'
    ),
    body := '{"queue": "email"}'::jsonb
  )$$
);

SELECT cron.schedule(
  'process-push-queue',
  '* * * * *',
  $$SELECT net.http_post(
    url := current_setting('app.settings.supabase_url') || '/functions/v1/process-queue',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || current_setting('app.settings.service_role_key'),
      'Content-Type', 'application/json'
    ),
    body := '{"queue": "push"}'::jsonb
  )$$
);

SELECT cron.schedule(
  'process-webhook-fx',
  '* * * * *',
  $$SELECT net.http_post(
    url := current_setting('app.settings.supabase_url') || '/functions/v1/process-queue',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || current_setting('app.settings.service_role_key'),
      'Content-Type', 'application/json'
    ),
    body := '{"queue": "webhook_side_effects"}'::jsonb
  )$$
);

SELECT cron.schedule(
  'process-admin-notif',
  '* * * * *',
  $$SELECT net.http_post(
    url := current_setting('app.settings.supabase_url') || '/functions/v1/process-queue',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || current_setting('app.settings.service_role_key'),
      'Content-Type', 'application/json'
    ),
    body := '{"queue": "admin_notification"}'::jsonb
  )$$
);

SELECT cron.schedule(
  'process-analytics',
  '* * * * *',
  $$SELECT process_analytics_queue()$$
);
