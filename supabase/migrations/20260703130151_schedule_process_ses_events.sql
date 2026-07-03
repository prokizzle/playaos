-- PLA-798: schedule the SES events SQS drain (1-minute; no-op until SES_EVENTS_SQS_URL set)
SELECT cron.unschedule('process-ses-events')
  WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'process-ses-events');

SELECT cron.schedule(
  'process-ses-events',
  '* * * * *',
  $$SELECT net.http_post(
      url := current_setting('app.settings.supabase_url') || '/functions/v1/process-ses-events',
      headers := jsonb_build_object(
        'Authorization', 'Bearer ' || current_setting('app.settings.service_role_key'),
        'Content-Type', 'application/json'),
      body := '{}'::jsonb)$$
);
