-- Daily cron job to sync BM data via Edge Function.
-- Runs at 6:00 AM UTC (11 PM PT) daily during June through September.
-- Uses pg_cron + pg_net to invoke the sync-burn-data Edge Function.

-- Enable extensions if not already enabled
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_cron;

-- Unschedule any existing job with the same name for idempotency
SELECT cron.unschedule('sync-burn-data-daily')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'sync-burn-data-daily');

-- Schedule: daily at 06:00 UTC, June–September only.
SELECT cron.schedule(
  'sync-burn-data-daily',
  '0 6 * 6-9 *',  -- minute hour day month(Jun-Sep) weekday
  $$
  DO $job$
  DECLARE
    supabase_url text := current_setting('app.settings.supabase_url', true);
    service_key  text := current_setting('app.settings.service_role_key', true);
  BEGIN
    IF supabase_url IS NULL OR service_key IS NULL THEN
      RAISE WARNING 'sync-burn-data-daily: app.settings.supabase_url or service_role_key not set — skipping';
      RETURN;
    END IF;

    PERFORM net.http_post(
      url := supabase_url || '/functions/v1/sync-burn-data',
      headers := jsonb_build_object(
        'Authorization', 'Bearer ' || service_key,
        'Content-Type', 'application/json'
      ),
      body := '{}'::jsonb
    );
  END $job$;
  $$
);
