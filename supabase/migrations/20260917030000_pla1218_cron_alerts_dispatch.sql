-- PLA-1218: soft-dispatch Node jobs so cron findings reach Sentry / admin email.
--
-- SQL functions keep their RAISE WARNING contract (local logs + existing
-- integration tests). When Vault `api_base_url` + `scheduled_jobs_key` are set
-- (ADR-089 arming), they also invoke the matching Node job:
--   application-audit      → digests to camp admins
--   webhook-alerts         → Sentry one issue per camp+provider
--   scheduled-job-alerts   → Sentry for ledger run_failed / run_orphaned
--
-- Soft-dispatch: blank/whitespace Vault secrets skip the Node path with a LOG
-- line so unarmed environments keep working. Application-audit and webhook-alert
-- schedules already exist; this migration also arms the hourly watchdog schedule
-- (PLA-1185 shipped the function unscheduled).

SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE OR REPLACE FUNCTION public.cron_application_audit()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  camp record;
  desync_count integer := 0;
  v_armed boolean;
BEGIN
  FOR camp IN
    SELECT a.org_id,
           o.slug,
           pg_catalog.count(*)::integer AS stuck
    FROM public.applications a
    JOIN public.organizations o ON o.id = a.org_id
    WHERE a.status = 'interview_scheduled'
      AND NOT EXISTS (
        SELECT 1 FROM public.interview_bookings ib
        WHERE ib.application_id = a.id
          AND ib.org_id = a.org_id
          AND ib.status = 'confirmed'
          AND ib.ends_at > pg_catalog.now()
      )
    GROUP BY a.org_id, o.slug
    ORDER BY 2, 1
  LOOP
    RAISE WARNING 'cron:application-audit: camp % (org %): % desync''d applications (interview_scheduled with no future booking)',
      camp.slug, camp.org_id, camp.stuck;
    desync_count := desync_count + camp.stuck;
  END LOOP;

  SELECT (
           SELECT nullif(pg_catalog.btrim(decrypted_secret, E' \t\r\n'), '') IS NOT NULL
           FROM vault.decrypted_secrets
           WHERE name = 'api_base_url'
           ORDER BY created_at DESC
           LIMIT 1
         )
     AND (
           SELECT nullif(pg_catalog.btrim(decrypted_secret, E' \t\r\n'), '') IS NOT NULL
           FROM vault.decrypted_secrets
           WHERE name = 'scheduled_jobs_key'
           ORDER BY created_at DESC
           LIMIT 1
         )
    INTO v_armed;

  IF v_armed THEN
    PERFORM public._invoke_scheduled_job('application-audit');
  ELSE
    RAISE LOG 'cron:application-audit: skipping node dispatch (Vault secrets unset)';
  END IF;

  RAISE LOG 'cron:application-audit: completed (% desync''d)', desync_count;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'cron:application-audit FAILED: % (SQLSTATE: %)', SQLERRM, SQLSTATE;
  RAISE;
END;
$$;

CREATE OR REPLACE FUNCTION public.cron_webhook_alerts()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  bucket record;
  failure_count integer := 0;
  v_armed boolean;
BEGIN
  FOR bucket IN
    SELECT w.org_id,
           o.slug,
           w.provider,
           pg_catalog.count(*)::integer AS failures
    FROM public.webhook_logs w
    JOIN public.organizations o ON o.id = w.org_id
    WHERE w.processing_status = 'failed'
      AND w.created_at >= pg_catalog.now() - interval '6 hours'
    GROUP BY w.org_id, o.slug, w.provider
    ORDER BY 2, 3
  LOOP
    RAISE WARNING 'cron:webhook-alerts: camp % (org %): % % webhook failures in last 6h',
      bucket.slug, bucket.org_id, bucket.failures, bucket.provider;
    failure_count := failure_count + bucket.failures;
  END LOOP;

  SELECT (
           SELECT nullif(pg_catalog.btrim(decrypted_secret, E' \t\r\n'), '') IS NOT NULL
           FROM vault.decrypted_secrets
           WHERE name = 'api_base_url'
           ORDER BY created_at DESC
           LIMIT 1
         )
     AND (
           SELECT nullif(pg_catalog.btrim(decrypted_secret, E' \t\r\n'), '') IS NOT NULL
           FROM vault.decrypted_secrets
           WHERE name = 'scheduled_jobs_key'
           ORDER BY created_at DESC
           LIMIT 1
         )
    INTO v_armed;

  IF v_armed THEN
    PERFORM public._invoke_scheduled_job('webhook-alerts');
  ELSE
    RAISE LOG 'cron:webhook-alerts: skipping node dispatch (Vault secrets unset)';
  END IF;

  RAISE LOG 'cron:webhook-alerts: completed (% failures in last 6h)', failure_count;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'cron:webhook-alerts FAILED: % (SQLSTATE: %)', SQLERRM, SQLSTATE;
  RAISE;
END;
$$;

-- Append Node dispatch to the existing scheduled-job watchdog. Body is replaced
-- wholesale so the WARNINGs and retention prune stay in one place; only the
-- armed dispatch is new.
CREATE OR REPLACE FUNCTION public.cron_scheduled_job_alerts()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  stuck_after constant interval := interval '30 minutes';
  auto_window constant interval := interval '24 hours';
  aged_out_reported_until constant interval := interval '7 days';
  failed_within constant interval := interval '2 hours';
  keep_runs_for constant interval := interval '30 days';
  email_retry_armed boolean;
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
  v_armed boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM cron.job j WHERE j.jobname = 'cron-email-retry' AND j.active
  ) INTO email_retry_armed;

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

  SELECT (
           SELECT nullif(pg_catalog.btrim(decrypted_secret, E' \t\r\n'), '') IS NOT NULL
           FROM vault.decrypted_secrets
           WHERE name = 'api_base_url'
           ORDER BY created_at DESC
           LIMIT 1
         )
     AND (
           SELECT nullif(pg_catalog.btrim(decrypted_secret, E' \t\r\n'), '') IS NOT NULL
           FROM vault.decrypted_secrets
           WHERE name = 'scheduled_jobs_key'
           ORDER BY created_at DESC
           LIMIT 1
         )
    INTO v_armed;

  IF v_armed THEN
    PERFORM public._invoke_scheduled_job('scheduled-job-alerts');
  ELSE
    RAISE LOG 'cron:scheduled-job-alerts: skipping node dispatch (Vault secrets unset)';
  END IF;

  RAISE LOG 'cron:scheduled-job-alerts: completed (% alerts, % runs pruned)', alert_count, pruned;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'cron:scheduled-job-alerts FAILED: % (SQLSTATE: %)', SQLERRM, SQLSTATE;
  RAISE;
END;
$$;

COMMENT ON FUNCTION public.cron_application_audit() IS
  'Per-camp interview_scheduled desync warnings; soft-dispatches application-audit Node job when Vault is armed (PLA-1218).';
COMMENT ON FUNCTION public.cron_webhook_alerts() IS
  'Per-camp per-provider webhook failure warnings; soft-dispatches webhook-alerts Node job when Vault is armed (PLA-1218).';
COMMENT ON FUNCTION public.cron_scheduled_job_alerts() IS
  'ADR-089 watchdog WARNINGs plus soft-dispatch of scheduled-job-alerts Node job when Vault is armed (PLA-1218).';

REVOKE ALL ON FUNCTION public.cron_application_audit() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cron_application_audit() TO service_role;

REVOKE ALL ON FUNCTION public.cron_webhook_alerts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cron_webhook_alerts() TO service_role;

REVOKE ALL ON FUNCTION public.cron_scheduled_job_alerts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cron_scheduled_job_alerts() TO service_role;

-- PLA-1185 shipped cron_scheduled_job_alerts() without a schedule. Arm it hourly
-- so ledger WARNINGs (and Node Sentry when Vault is set) actually fire.
DO $body$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cron-scheduled-job-alerts') THEN
    PERFORM cron.schedule(
      'cron-scheduled-job-alerts',
      '0 * * * *',
      $cmd$SELECT public.cron_scheduled_job_alerts()$cmd$
    );
  END IF;
END
$body$;
