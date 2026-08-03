-- PLA-993: BM ingest staleness / sync-failure alerts.
-- Same channel as SES/queue failures: RAISE WARNING from pg_cron so Supabase
-- Postgres logs surface the digest (mirrors cron_webhook_alerts).

SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE OR REPLACE FUNCTION public.cron_bm_sync_alerts()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  y integer := EXTRACT(YEAR FROM now())::integer;
  stale_after interval := interval '3 hours';
  res text;
  resources text[] := ARRAY['camp', 'art', 'event'];
  latest_status text;
  latest_error text;
  last_success_at timestamptz;
  mirror_rows bigint;
  alert_count integer := 0;
BEGIN
  FOREACH res IN ARRAY resources LOOP
    SELECT r.status, r.error
      INTO latest_status, latest_error
    FROM public.bm_sync_runs r
    WHERE r.resource = res AND r.year = y
    ORDER BY r.started_at DESC
    LIMIT 1;

    SELECT r.finished_at
      INTO last_success_at
    FROM public.bm_sync_runs r
    WHERE r.resource = res AND r.year = y AND r.status = 'success'
    ORDER BY r.started_at DESC
    LIMIT 1;

    IF latest_status IS NULL THEN
      RAISE WARNING 'cron:bm-sync-alerts: %/% never_run (no bm_sync_runs rows)', res, y;
      alert_count := alert_count + 1;
      CONTINUE;
    END IF;

    IF latest_status = 'failed' AND latest_error ILIKE '%BURNING_MAN_API_KEY is not set%' THEN
      RAISE WARNING 'cron:bm-sync-alerts: %/% never_configured (%)', res, y, latest_error;
      alert_count := alert_count + 1;
      CONTINUE;
    END IF;

    IF latest_status = 'failed' THEN
      RAISE WARNING 'cron:bm-sync-alerts: %/% sync_failing (%)', res, y, COALESCE(latest_error, 'unknown');
      alert_count := alert_count + 1;
      CONTINUE;
    END IF;

    -- How many rows we are actually serving for this resource-year. Staleness is a
    -- property of the data we hold, not of what the last sync happened to return:
    -- gating on `last_success_rows > 0` meant that once upstream started returning
    -- nothing, an already-populated mirror aged indefinitely without ever alerting.
    EXECUTE format('SELECT count(*) FROM public.%I WHERE year = $1',
                   CASE res WHEN 'camp' THEN 'bm_camps'
                                 WHEN 'art'  THEN 'bm_art'
                                 ELSE 'bm_events' END)
      INTO mirror_rows USING y;

    -- A zero-row sync is legitimate while we hold nothing (BM has not published
    -- yet) — do not alert on age alone. Once the mirror has rows, age matters.
    IF last_success_at IS NOT NULL
       AND last_success_at < now() - stale_after
       AND mirror_rows > 0 THEN
      RAISE WARNING 'cron:bm-sync-alerts: %/% stale (last success %)', res, y, last_success_at;
      alert_count := alert_count + 1;
    END IF;
  END LOOP;

  RAISE LOG 'cron:bm-sync-alerts: completed (% alerts for year %)', alert_count, y;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'cron:bm-sync-alerts FAILED: % (SQLSTATE: %)', SQLERRM, SQLSTATE;
  RAISE;
END;
$$;

REVOKE ALL ON FUNCTION public.cron_bm_sync_alerts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cron_bm_sync_alerts() TO service_role;

SELECT cron.unschedule('cron-bm-sync-alerts')
  WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cron-bm-sync-alerts');

-- Hourly, a few minutes after enqueue-bm-sync (top of hour) so a fresh run
-- has time to finish before we judge staleness.
SELECT cron.schedule(
  'cron-bm-sync-alerts',
  '15 * * * *',
  $$SELECT public.cron_bm_sync_alerts()$$
);
