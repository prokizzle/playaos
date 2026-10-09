-- psql "$PLAYAOS_READONLY_DATABASE_URL" -v org_id='<verified Waffles org UUID>' -f scripts/waffles-cutover-readiness.sql
-- Restricted operator artifact: identifiers are included, tokens/credentials/cron command bodies are not.
\set ON_ERROR_STOP on
BEGIN TRANSACTION READ ONLY;
SELECT now() AS observed_at, :'org_id'::uuid AS org_id;
SELECT provider, category, scope, is_active, credentials_vault_id IS NOT NULL AS has_vault_reference
FROM public.org_integrations WHERE org_id = :'org_id'::uuid ORDER BY provider;
SELECT user_id, token_expires_at, granted_scopes, credentials_vault_id IS NOT NULL AS has_vault_reference
FROM public.admin_google_tokens WHERE org_id = :'org_id'::uuid ORDER BY user_id;
SELECT calendar_id IS NOT NULL AS has_calendar, token_expires_at, granted_scopes,
       credentials_vault_id IS NOT NULL AS has_vault_reference
FROM public.org_google_connections WHERE org_id = :'org_id'::uuid;
-- Lists every schedule, including manually added jobs. Do not emit command: it may embed credentials.
SELECT jobid, jobname, schedule, active FROM cron.job ORDER BY jobname;
SELECT job, status, started_at, finished_at FROM public.scheduled_job_runs
WHERE started_at > now() - interval '72 hours' ORDER BY started_at DESC;
-- Presence only; never read vault.decrypted_secrets into reports.
SELECT name, count(*) AS secret_count FROM vault.secrets
WHERE name IN ('api_base_url', 'scheduled_jobs_key') GROUP BY name;
ROLLBACK;
