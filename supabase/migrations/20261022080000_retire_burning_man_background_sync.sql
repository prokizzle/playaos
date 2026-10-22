-- ADR-118 / playa-sa6: MCP now fetches official data on demand.
-- Keep all imported data, queues/DLQs and historical runs; no purge or schema drop.
SET lock_timeout = '2s';
SET statement_timeout = '20s';
DO $$
DECLARE job record;
BEGIN
  FOR job IN SELECT jobid FROM cron.job WHERE jobname IN (
    'enqueue-bm-sync', 'process-bm_sync', 'process-bm_embed',
    'cron-bm-sync-alerts', 'cron-bm-embedding-alerts'
  ) LOOP
    PERFORM cron.unschedule(job.jobid);
  END LOOP;
END $$;

-- Fail closed for old/manual producers too, without breaking function dependencies.
CREATE OR REPLACE FUNCTION public.enqueue_bm_sync_jobs(p_year integer DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'Burning Man background sync is retired; use MCP on-demand discovery';
END $$;
CREATE OR REPLACE FUNCTION public.enqueue_bm_embedding_job(p_resource text, p_year integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'Burning Man embeddings are retired';
END $$;
REVOKE ALL ON FUNCTION public.enqueue_bm_sync_jobs(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enqueue_bm_embedding_job(text, integer) FROM PUBLIC, anon, authenticated;
