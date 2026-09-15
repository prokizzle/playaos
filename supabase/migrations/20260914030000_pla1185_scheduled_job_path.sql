-- PLA-1185 (ADR-089): the Node path for scheduled jobs, shipped switched off.
--
-- pg_cron stays the only scheduler (ADR-083). Some jobs need portal-data: per-camp
-- email providers, rendered email, vendor credentials. They cannot run in plpgsql
-- or Deno, so this adds a third invocation path next to plpgsql jobs and
-- queue -> Edge:
--
--   pg_cron -> public.cron_<job>() -> public._invoke_scheduled_job(job)
--     -> pg_net POST <api_base_url>/api/internal/jobs/<job>   (services/api)
--     -> scheduled_job_runs lease -> portal-data
--
-- NOTHING HERE IS ARMED. This migration adds no pg_cron entry, no Vault row and no
-- env var. The functions exist, but nothing calls them until a separate arming
-- migration merges, after SCHEDULED_JOBS_KEY is set on playa-os-api and the
-- api_base_url / scheduled_jobs_key Vault rows exist.
--
-- pg_net is fire-and-forget. A cron run only proves the request was queued; a 401,
-- 503 or timeout lands in net._http_response, which nothing reads (ADR-069). So the
-- handler records every run in scheduled_job_runs, and cron_scheduled_job_alerts()
-- warns on those rows, or on their absence when a run was owed.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

-- ============================================================================
-- Run ledger
-- ============================================================================
-- Status vocabulary matches bm_sync_runs ('running', 'success', 'failed'), plus
-- 'partial' for a run that stopped with work left over.
--
-- The row with status 'running' is also the lease: the partial unique index
-- allows one per job, so overlapping invocations cannot both run. It replaces the
-- email retry executor's session advisory lock, which was taken and released in
-- separate statements on a pooled connection and could leak.
CREATE TABLE IF NOT EXISTS public.scheduled_job_runs (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  job              text        NOT NULL,
  invocation_id    uuid,
  status           text        NOT NULL DEFAULT 'running',
  stats            jsonb       NOT NULL DEFAULT '{}'::jsonb,
  error            text,
  started_at       timestamptz NOT NULL DEFAULT now(),
  finished_at      timestamptz,
  lease_expires_at timestamptz NOT NULL,
  CONSTRAINT scheduled_job_runs_job_check    CHECK (job ~ '^[a-z][a-z0-9-]{1,62}$'),
  CONSTRAINT scheduled_job_runs_status_check CHECK (status = ANY (ARRAY['running', 'success', 'partial', 'failed']::text[])),
  -- A finished run has a finish time and a running one does not. The alerts read
  -- finished_at as "last success", so a success without it would read as never.
  CONSTRAINT scheduled_job_runs_finished_check CHECK ((status = 'running') = (finished_at IS NULL))
);

-- The lease. At most one running row per job.
-- squawk-ignore require-concurrent-index-creation
CREATE UNIQUE INDEX IF NOT EXISTS scheduled_job_runs_one_running_per_job
  ON public.scheduled_job_runs (job) WHERE status = 'running';

-- "Latest run for this job" is what the alerts read.
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX IF NOT EXISTS idx_scheduled_job_runs_job_started
  ON public.scheduled_job_runs (job, started_at DESC);

-- Service role only. RLS with no policies denies every browser role, and the
-- grant is dropped too so a future permissive policy cannot become a read path.
-- Run history exposes failure modes and whether the job key is configured.
ALTER TABLE public.scheduled_job_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.scheduled_job_runs FROM anon, authenticated;

COMMENT ON TABLE public.scheduled_job_runs IS
  'One row per run of a Node scheduled job invoked by pg_cron through _invoke_scheduled_job() (PLA-1185, ADR-089). The status=running row is the per-job lease. Written only by services/api via dbAdmin; read by cron_scheduled_job_alerts().';

-- ============================================================================
-- Invoker: POST one job to services/api
-- ============================================================================
CREATE OR REPLACE FUNCTION public._invoke_scheduled_job(p_job text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
-- Empty search_path: SECURITY DEFINER with a writable schema in the path invites
-- search-path hijacking, so every name below is schema-qualified.
SET search_path = ''
AS $$
DECLARE
  v_url text;
  v_key text;
  v_req bigint;
BEGIN
  -- p_job is appended to the URL path. Cron commands pass literals, but the
  -- same pattern as the table CHECK keeps a bad name from reaching the request.
  IF p_job IS NULL OR p_job !~ '^[a-z][a-z0-9-]{1,62}$' THEN
    RAISE EXCEPTION '_invoke_scheduled_job(%): invalid job name', p_job;
  END IF;

  -- Separate secrets from the Edge worker's project_url / queue_worker_key, so the
  -- Edge key never has to be copied into Vercel. ORDER BY created_at DESC LIMIT 1:
  -- vault.secrets.name is not unique, and during a key rotation the newer row is
  -- the live one.
  --
  -- Both values are trimmed of spaces, tabs and line breaks. A value pasted into
  -- Vault with a trailing newline would otherwise go into the URL or the header and
  -- fail every call with a 401.
  SELECT pg_catalog.btrim(decrypted_secret, E' \t\r\n') INTO v_url FROM vault.decrypted_secrets
    WHERE name = 'api_base_url' ORDER BY created_at DESC LIMIT 1;
  SELECT pg_catalog.btrim(decrypted_secret, E' \t\r\n') INTO v_key FROM vault.decrypted_secrets
    WHERE name = 'scheduled_jobs_key' ORDER BY created_at DESC LIMIT 1;

  IF nullif(v_url, '') IS NULL THEN
    RAISE EXCEPTION '_invoke_scheduled_job(%): missing Vault secret api_base_url', p_job;
  END IF;
  -- The key rides in the first request's header, before any redirect, so a plain
  -- http URL would send it across the network in cleartext.
  IF v_url !~* '^https://' THEN
    RAISE EXCEPTION '_invoke_scheduled_job(%): api_base_url must be https', p_job;
  END IF;
  IF nullif(v_key, '') IS NULL THEN
    RAISE EXCEPTION '_invoke_scheduled_job(%): missing Vault secret scheduled_jobs_key', p_job;
  END IF;

  -- Authorization only: the dual apikey header on _invoke_queue_worker exists for
  -- Supabase's Edge key convention, which a Vercel route does not share.
  -- scheduledAt is UTC with a Z suffix so a strict ISO-8601 parser accepts it.
  -- The 60s timeout matches the route's maxDuration; a longer run still finishes
  -- server-side, and its outcome is in scheduled_job_runs either way.
  SELECT net.http_post(
    url := pg_catalog.rtrim(v_url, '/') || '/api/internal/jobs/' || p_job,
    headers := pg_catalog.jsonb_build_object(
      'Authorization', 'Bearer ' || v_key,
      'Content-Type', 'application/json'
    ),
    body := pg_catalog.jsonb_build_object(
      'invocationId', pg_catalog.gen_random_uuid(),
      'scheduledAt', pg_catalog.to_char(pg_catalog.now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    ),
    timeout_milliseconds := 60000
  ) INTO v_req;

  IF v_req IS NULL THEN
    RAISE EXCEPTION '_invoke_scheduled_job(%): pg_net did not enqueue the request', p_job;
  END IF;
END;
$$;

-- ============================================================================
-- email-retry: POST only when there is work
-- ============================================================================
-- The 24-hour window is the automatic retry window: rows due longer ago than that
-- are left for an admin Retry rather than sent months late on arming. The executor
-- applies the same window, and cron_scheduled_job_alerts() reports the rows that
-- fall outside it (email_retry_backlog_aged_out) so they do not vanish.
CREATE OR REPLACE FUNCTION public.cron_email_retry()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_has_work boolean;
BEGIN
  -- Readiness gate, deliberately FAIL-OPEN, in the shape of _invoke_queue_worker
  -- (PLA-1158): it only skips a POST it has confirmed has no work. If the probe
  -- errors, warn and invoke anyway, so a broken probe cannot silently stop retries.
  --
  -- Work is a pending retry due inside the window (served by
  -- idx_email_retries_next_retry) or a claim abandoned mid-send.
  BEGIN
    SELECT EXISTS (
      SELECT 1 FROM public.email_retries r
      WHERE r.status = 'pending'
        AND r.next_retry_at <= pg_catalog.now()
        AND r.next_retry_at > pg_catalog.now() - interval '24 hours'
    ) OR EXISTS (
      -- A row left in_progress by a run that died mid-send. Only a run releases it,
      -- once claimed longer than RETRY_CLAIM_TIMEOUT_MS (retry-config.ts, the same
      -- 15 minutes). Without this branch it would stay claimed until some other
      -- retry happened to come due, which may be never.
      SELECT 1 FROM public.email_retries r
      WHERE r.status = 'in_progress'
        AND r.updated_at < pg_catalog.now() - interval '15 minutes'
    ) INTO v_has_work;

    IF v_has_work IS NOT TRUE THEN
      RETURN;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'cron:email-retry: readiness probe failed (%), invoking anyway', SQLERRM;
  END;

  -- The attempt cap stays in Node (MAX_RETRIES in retry-config.ts). A pending row
  -- past the cap still opens the gate; that costs a no-op POST per tick, bounded by
  -- the 24-hour window, and avoids a second copy of the cap here.
  PERFORM public._invoke_scheduled_job('email-retry');
END;
$$;

-- ============================================================================
-- Alerts for the Node path
-- ============================================================================
-- Same channel as the other cron alerts: RAISE WARNING into the Postgres log.
--
-- The email-retry warnings (the backlog and stuck-claim bands, never_run and
-- no_recent_success) wait for email-retry to be armed: its pg_cron entry exists and
-- is active. run_failed and run_orphaned read the ledger and apply to any job with
-- rows in it, armed or not, so a failed manual ping probe warns as soon as this
-- function is scheduled.
--
-- cron.job has RLS (username = current_user). This function runs as its owner,
-- postgres, which bypasses RLS on Supabase, so it sees the entry whichever role
-- scheduled it.
CREATE OR REPLACE FUNCTION public.cron_scheduled_job_alerts()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  -- Five-minute ticks and a 60-second run: 30 minutes is several missed ticks.
  stuck_after constant interval := interval '30 minutes';
  -- Must match the automatic window in cron_email_retry() and the executor.
  auto_window constant interval := interval '24 hours';
  -- An aged-out row stays pending until an admin acts, so reporting every one would
  -- warn each hour for good. A row is reported until it has been due for 7 days.
  aged_out_reported_until constant interval := interval '7 days';
  -- Hourly alerts: a failure is reported on the next one or two runs, then drops
  -- off unless the job keeps failing.
  failed_within constant interval := interval '2 hours';
  keep_runs_for constant interval := interval '30 days';
  email_retry_armed boolean;
  -- Rows that owe a run: pending rows stuck past stuck_after, plus unreleased claims.
  email_retry_stuck bigint := 0;
  band record;
  run record;
  rows_due bigint;
  oldest_due timestamptz;
  top_camps text;
  last_run_at timestamptz;
  last_success_at timestamptz;
  pruned integer;
  alert_count integer := 0;
BEGIN
  -- ---- email-retry ---------------------------------------------------------
  -- Every query below runs whether or not the job is armed; only the warnings
  -- wait. That keeps the whole body exercised by the local integration test,
  -- where nothing is armed.
  SELECT EXISTS (
    SELECT 1 FROM cron.job j WHERE j.jobname = 'cron-email-retry' AND j.active
  ) INTO email_retry_armed;

  -- Each band counts rows in one status whose timestamp is at or before
  -- now - overdue_by and, when due_within is set, after now - due_within. A pending
  -- row is timed by when it fell due, an in_progress claim by when it was claimed.
  FOR band IN
    SELECT b.name,
           b.status,
           b.hint,
           pg_catalog.now() - b.overdue_by AS due_at_or_before,
           pg_catalog.now() - b.due_within AS due_after
    FROM (VALUES
      ('email_retry_backlog_stuck', 'pending'::public.email_retry_status, stuck_after, auto_window,
       'pending, overdue by 30m-24h and not sent; retries are not keeping up'),
      ('email_retry_backlog_aged_out', 'pending'::public.email_retry_status, auto_window, aged_out_reported_until,
       'pending, due 1-7 days ago and outside the automatic retry window; only an admin Retry sends them'),
      ('email_retry_claims_stuck', 'in_progress'::public.email_retry_status, stuck_after, NULL::interval,
       'claimed in_progress over 30m ago and never released; the claiming run died and no run has released them')
    ) AS b(name, status, overdue_by, due_within, hint)
  LOOP
    SELECT pg_catalog.sum(c.n)::bigint,
           pg_catalog.min(c.oldest),
           pg_catalog.string_agg(c.label, ', ' ORDER BY c.n DESC, c.label) FILTER (WHERE c.rank <= 5)
      INTO rows_due, oldest_due, top_camps
    FROM (
      SELECT o.slug || ': ' || pg_catalog.count(*) AS label,
             pg_catalog.count(*) AS n,
             pg_catalog.min(CASE WHEN r.status = 'in_progress' THEN r.updated_at ELSE r.next_retry_at END) AS oldest,
             pg_catalog.row_number() OVER (ORDER BY pg_catalog.count(*) DESC, r.org_id) AS rank
      FROM public.email_retries r
      JOIN public.organizations o ON o.id = r.org_id
      WHERE r.status = band.status
        AND CASE WHEN r.status = 'in_progress' THEN r.updated_at ELSE r.next_retry_at END <= band.due_at_or_before
        AND (band.due_after IS NULL
             OR CASE WHEN r.status = 'in_progress' THEN r.updated_at ELSE r.next_retry_at END > band.due_after)
      GROUP BY r.org_id, o.slug
    ) c;

    IF band.name IN ('email_retry_backlog_stuck', 'email_retry_claims_stuck') THEN
      email_retry_stuck := email_retry_stuck + COALESCE(rows_due, 0);
    END IF;

    IF email_retry_armed AND rows_due > 0 THEN
      RAISE WARNING 'cron:scheduled-job-alerts: email-retry % (% rows %; oldest %; top camps: %)',
        band.name, rows_due, band.hint, oldest_due, top_camps;
      alert_count := alert_count + 1;
    END IF;
  END LOOP;

  SELECT pg_catalog.max(r.started_at),
         pg_catalog.max(r.finished_at) FILTER (WHERE r.status IN ('success', 'partial'))
    INTO last_run_at, last_success_at
  FROM public.scheduled_job_runs r
  WHERE r.job = 'email-retry';

  -- email-retry is gated on work, so an idle tick writes no run and silence is
  -- healthy. A run is owed only once rows have sat overdue, or a claim has sat
  -- unreleased, past stuck_after. When one is owed and no row exists, the POST is not
  -- reaching the handler at all: a key mismatch (401), SCHEDULED_JOBS_KEY unset (503),
  -- Deployment Protection or a timeout. None of those write a ledger row, which is
  -- why this branch exists.
  --
  -- A future job adds its own block here; an ungated job owes a run on every tick.
  IF email_retry_armed AND email_retry_stuck > 0 THEN
    IF last_run_at IS NULL THEN
      RAISE WARNING 'cron:scheduled-job-alerts: email-retry never_run (armed, % rows overdue, no scheduled_job_runs row; the POST is not reaching the handler, check net._http_response)',
        email_retry_stuck;
      alert_count := alert_count + 1;
    ELSIF last_success_at IS NULL OR last_success_at < pg_catalog.now() - stuck_after THEN
      RAISE WARNING 'cron:scheduled-job-alerts: email-retry no_recent_success (armed, % rows overdue, last success %, last run started %)',
        email_retry_stuck, COALESCE(last_success_at::text, 'never'), last_run_at;
      alert_count := alert_count + 1;
    END IF;
  END IF;

  -- ---- every job in the ledger ---------------------------------------------
  -- A failed latest run. Lease reaping marks an orphan 'failed' with
  -- error 'lease_expired', so a crashed run surfaces here once it is reaped.
  FOR run IN
    SELECT DISTINCT ON (r.job) r.job, r.status, r.error, r.finished_at
    FROM public.scheduled_job_runs r
    WHERE r.status <> 'running'
    ORDER BY r.job, r.started_at DESC
  LOOP
    IF run.status = 'failed' AND run.finished_at >= pg_catalog.now() - failed_within THEN
      RAISE WARNING 'cron:scheduled-job-alerts: % run_failed (finished %: %)',
        run.job, run.finished_at, COALESCE(run.error, 'unknown');
      alert_count := alert_count + 1;
    END IF;
  END LOOP;

  -- Still 'running' after its lease: the function was killed or timed out before
  -- it recorded a result, and no later invocation has reaped it yet.
  FOR run IN
    SELECT r.job, r.id, r.started_at, r.lease_expires_at
    FROM public.scheduled_job_runs r
    WHERE r.status = 'running'
      AND r.lease_expires_at < pg_catalog.now()
    ORDER BY r.job
  LOOP
    RAISE WARNING 'cron:scheduled-job-alerts: % run_orphaned (run %, started %, lease expired %)',
      run.job, run.id, run.started_at, run.lease_expires_at;
    alert_count := alert_count + 1;
  END LOOP;

  -- ---- retention -------------------------------------------------------------
  -- A five-minute job writes up to ~288 rows a day. Keep 30 days, but never delete
  -- a running row (an orphan must keep alerting), a job's latest success (which
  -- tells no_recent_success apart from never_run), or its latest finished run (so a
  -- job with no success in 30 days still shows it ran, and is not reported as
  -- never_run).
  DELETE FROM public.scheduled_job_runs r
  WHERE r.started_at < pg_catalog.now() - keep_runs_for
    AND r.status <> 'running'
    AND r.id NOT IN (
      (SELECT DISTINCT ON (s.job) s.id
       FROM public.scheduled_job_runs s
       WHERE s.status IN ('success', 'partial')
       ORDER BY s.job, s.started_at DESC)
      UNION ALL
      (SELECT DISTINCT ON (s.job) s.id
       FROM public.scheduled_job_runs s
       WHERE s.status <> 'running'
       ORDER BY s.job, s.started_at DESC)
    );
  GET DIAGNOSTICS pruned = ROW_COUNT;

  RAISE LOG 'cron:scheduled-job-alerts: completed (% alerts, % runs pruned)', alert_count, pruned;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'cron:scheduled-job-alerts FAILED: % (SQLSTATE: %)', SQLERRM, SQLSTATE;
  RAISE;
END;
$$;

-- Supabase's default privileges grant EXECUTE on new public functions to anon and
-- authenticated, so revoking from PUBLIC alone would leave all three callable over
-- PostgREST RPC. pg_cron runs them as the owner.
REVOKE ALL ON FUNCTION public._invoke_scheduled_job(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._invoke_scheduled_job(text) TO service_role;

REVOKE ALL ON FUNCTION public.cron_email_retry() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cron_email_retry() TO service_role;

REVOKE ALL ON FUNCTION public.cron_scheduled_job_alerts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cron_scheduled_job_alerts() TO service_role;
