-- PLA-990: BM ingest — pgmq queue + hourly enqueue + process-queue poller.
-- Shape: cron enqueue (camp → art → event) → pgmq → process-queue → bm-sync consumer
-- → BM API → upsert bm_* (PLA-989) + bm_sync_runs.
-- Mirrors 20260612211743_pla_720_givebutter_queues.sql and
-- 20260614172623_fix_pgmq_cron_missing_ok.sql (_invoke_queue_worker).

SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE EXTENSION IF NOT EXISTS pgmq;
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

DO $$
DECLARE
  q text;
  queues text[] := ARRAY[
    'playaos_bm_sync_queue',
    'playaos_bm_sync_dlq'
  ];
BEGIN
  FOREACH q IN ARRAY queues LOOP
    IF NOT EXISTS (SELECT 1 FROM pgmq.meta WHERE queue_name = q) THEN
      PERFORM pgmq.create(q);
    END IF;
  END LOOP;
END $$;

-- Enqueue camp → art → event for a year (events soft-join camp/art; order matters for PLA-991).
-- Hourly cron uses the current calendar year; prior years are backfilled once (PLA-991).
CREATE OR REPLACE FUNCTION public.enqueue_bm_sync_jobs(p_year integer DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pgmq
AS $$
DECLARE
  y integer := COALESCE(p_year, EXTRACT(YEAR FROM now())::integer);
  resource text;
  resources text[] := ARRAY['camp', 'art', 'event'];
BEGIN
  FOREACH resource IN ARRAY resources LOOP
    PERFORM pgmq.send(
      'playaos_bm_sync_queue',
      jsonb_build_object(
        'type', 'bm_sync',
        'resource', resource,
        'year', y,
        'retryCount', 0
      )
    );
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.enqueue_bm_sync_jobs(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.enqueue_bm_sync_jobs(integer) TO service_role;

SELECT cron.unschedule('enqueue-bm-sync')
  WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'enqueue-bm-sync');

SELECT cron.schedule(
  'enqueue-bm-sync',
  '0 * * * *',
  $$SELECT public.enqueue_bm_sync_jobs()$$
);

SELECT cron.unschedule('process-bm_sync')
  WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'process-bm_sync');

SELECT cron.schedule(
  'process-bm_sync',
  '* * * * *',
  $$SELECT public._invoke_queue_worker('bm_sync')$$
);
