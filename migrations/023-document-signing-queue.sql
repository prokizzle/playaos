-- Create document signing queue and DLQ
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pgmq.meta WHERE queue_name = 'playaos_document_signing_queue') THEN
    PERFORM pgmq.create('playaos_document_signing_queue');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pgmq.meta WHERE queue_name = 'playaos_document_signing_dlq') THEN
    PERFORM pgmq.create('playaos_document_signing_dlq');
  END IF;
END $$;

-- pg_cron schedule: process document signing queue every minute
SELECT cron.unschedule('process-document-signing') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'process-document-signing');

SELECT cron.schedule(
  'process-document-signing',
  '* * * * *',
  $$SELECT net.http_post(
    url := current_setting('app.settings.supabase_url') || '/functions/v1/process-queue',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || current_setting('app.settings.service_role_key'),
      'Content-Type', 'application/json'
    ),
    body := '{"queue": "document_signing"}'::jsonb
  )$$
);
