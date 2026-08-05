-- PLA-1034: alert when the BM embedding pipeline stops working.
--
-- Why this exists: the pipeline shipped in PLA-1018 and then failed 54 times in a
-- row over ~5 hours on `AI_GATEWAY_API_KEY is not set`, embedding nothing, with
-- zero signal anywhere. ADR-070 deliberately has search degrade to lexical when
-- the credential is missing, so nothing user-facing errors — which is exactly why
-- it needs its own alert rather than relying on someone noticing bad results.
--
-- cron_bm_sync_alerts() (PLA-993) covers the *mirror sync* only and would never
-- have caught this: sync was healthy the entire time.
--
-- Same channel as the sync/SES/queue alerts: RAISE WARNING from pg_cron into the
-- Postgres log. No new notification surface.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE OR REPLACE FUNCTION public.cron_bm_embedding_alerts()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  y integer := EXTRACT(YEAR FROM now())::integer;
  -- Embedding jobs are enqueued after each hourly sync, so 3h tolerates two
  -- missed cycles before we call a backlog stuck. Matches cron_bm_sync_alerts.
  stuck_after interval := interval '3 hours';
  -- A healthy run finishes in seconds; 15 minutes unambiguously separates a run
  -- in flight from one orphaned by a crashed worker.
  orphan_after interval := interval '15 minutes';
  res text;
  resources text[] := ARRAY['camp', 'art', 'event'];
  latest_status text;
  latest_error text;
  latest_started_at timestamptz;
  last_success_at timestamptz;
  mirror_rows bigint;
  unembedded_rows bigint;
  alert_count integer := 0;
BEGIN
  FOREACH res IN ARRAY resources LOOP
    SELECT r.status, r.error, r.started_at
      INTO latest_status, latest_error, latest_started_at
    FROM public.bm_embedding_runs r
    WHERE r.resource = res AND r.year = y
    ORDER BY r.started_at DESC
    LIMIT 1;

    SELECT r.finished_at
      INTO last_success_at
    FROM public.bm_embedding_runs r
    WHERE r.resource = res AND r.year = y AND r.status = 'success'
    ORDER BY r.started_at DESC
    LIMIT 1;

    -- Rows we hold in the mirror, and how many of those have no embedding at all.
    --
    -- Deliberately NOT bm_embedding_candidates(): that function takes the
    -- embedding model as a parameter, so this alert would have to hardcode the
    -- literal from bm-embed.ts. If the two ever drifted, the alert would keep
    -- reporting confidently against the wrong model — a silent mismeasurement,
    -- which is the failure class this whole function exists to remove. A plain
    -- "no embedding row exists" check needs no model and cannot drift.
    --
    -- Trade-off: rows needing RE-embedding (content hash or model changed) are
    -- not counted as backlog here. Those still produce runs, so the failing/
    -- never_configured branches above cover them.
    EXECUTE format(
      'SELECT count(*), count(*) FILTER (WHERE NOT EXISTS (
         SELECT 1 FROM public.bm_embeddings be
         WHERE be.resource = $2 AND be.uid = m.uid AND be.year = m.year))
       FROM public.%I m WHERE m.year = $1',
      CASE res WHEN 'camp' THEN 'bm_camps'
               WHEN 'art'  THEN 'bm_art'
               ELSE 'bm_events' END)
      INTO mirror_rows, unembedded_rows USING y, res;

    -- Nothing mirrored yet (BM has not published this resource-year). Not a
    -- failure — the sync alert owns that case.
    IF mirror_rows = 0 THEN
      CONTINUE;
    END IF;

    -- Report the measured backlog rather than assuming it is total: this branch
    -- only proves no *run* was recorded, and rows can still be embedded (e.g. if
    -- bm_embedding_runs were pruned).
    IF latest_status IS NULL THEN
      RAISE WARNING 'cron:bm-embedding-alerts: %/% never_run (% of % rows unembedded, no run recorded)',
        res, y, unembedded_rows, mirror_rows;
      alert_count := alert_count + 1;
      CONTINUE;
    END IF;

    -- The exact condition that went unnoticed for 5 hours. Called out separately
    -- from a generic failure because the remedy is specific: set the Edge secret.
    IF latest_status = 'failed' AND latest_error ILIKE '%AI_GATEWAY_API_KEY is not set%' THEN
      RAISE WARNING 'cron:bm-embedding-alerts: %/% never_configured (%) — set the AI_GATEWAY_API_KEY Edge Function secret',
        res, y, latest_error;
      alert_count := alert_count + 1;
      CONTINUE;
    END IF;

    IF latest_status = 'failed' THEN
      RAISE WARNING 'cron:bm-embedding-alerts: %/% embedding_failing (%)',
        res, y, COALESCE(latest_error, 'unknown');
      alert_count := alert_count + 1;
      CONTINUE;
    END IF;

    -- bm-embed.ts inserts status='running' before calling the Gateway and only
    -- rewrites it on completion, so a crash, timeout, or lost network leaves the
    -- row 'running' forever.
    --
    -- Both readings of that status need distinct handling, which is why this is
    -- not a plain `CONTINUE`: skipping every 'running' run would make an orphan
    -- permanently silent — the same blind spot this function exists to remove.
    -- A healthy run finishes in seconds, so 15 minutes separates the two cases
    -- with a wide margin.
    IF latest_status = 'running' THEN
      IF latest_started_at < now() - orphan_after THEN
        RAISE WARNING 'cron:bm-embedding-alerts: %/% run_orphaned (started %, still ''running'' — worker crashed or timed out)',
          res, y, latest_started_at;
        alert_count := alert_count + 1;
      END IF;
      -- Recent and still running: work is in flight. Saying "stuck" here would
      -- fire on a backfill that is actively making progress.
      CONTINUE;
    END IF;

    -- Staleness only means something while work remains. Once a resource-year is
    -- fully embedded the consumer correctly stops running, and last_success_at
    -- ages forever — alerting on age alone would fire permanently on a healthy
    -- pipeline, which is how alerts get muted and stop being read.
    IF unembedded_rows > 0
       AND (last_success_at IS NULL OR last_success_at < now() - stuck_after) THEN
      RAISE WARNING 'cron:bm-embedding-alerts: %/% stuck (% of % rows unembedded, last success %)',
        res, y, unembedded_rows, mirror_rows, COALESCE(last_success_at::text, 'never');
      alert_count := alert_count + 1;
    END IF;
  END LOOP;

  RAISE LOG 'cron:bm-embedding-alerts: completed (% alerts for year %)', alert_count, y;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'cron:bm-embedding-alerts FAILED: % (SQLSTATE: %)', SQLERRM, SQLSTATE;
  RAISE;
END;
$$;

REVOKE ALL ON FUNCTION public.cron_bm_embedding_alerts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cron_bm_embedding_alerts() TO service_role;

SELECT cron.unschedule('cron-bm-embedding-alerts')
  WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cron-bm-embedding-alerts');

-- Hourly at :25 — after enqueue-bm-sync (:00) and cron-bm-sync-alerts (:15), so a
-- fresh sync has enqueued its embedding jobs and they have had time to run before
-- we judge a backlog stuck.
SELECT cron.schedule(
  'cron-bm-embedding-alerts',
  '25 * * * *',
  $$SELECT public.cron_bm_embedding_alerts()$$
);
