-- Unschedule cron-token-expiry: the Google Calendar token refresher (ADR-053)
-- has no users to serve — admin_google_tokens has zero rows, no GOOGLE_CLIENT_ID
-- / GOOGLE_CLIENT_SECRET Edge secrets exist, and the target Edge Function was
-- never deployed. The job has only ever produced a daily GUC error
-- ("unrecognized configuration parameter", same never-configured
-- app.settings.* as ADR-069).
--
-- Deliberately unscheduled rather than ported to the Vault invoker pattern:
-- deploying the function now would trade a loud daily failure for a daily
-- no-op that 500s the moment a user connects (missing Google creds). When the
-- calendar integration onboards its first admin, the same change must set the
-- GOOGLE_* Edge secrets — that is the moment to deploy the function and
-- re-schedule this job onto a Vault-backed invoker (mirror
-- 20260803220000_ses_events_vault_invoker.sql).

SET lock_timeout = '2s';
SET statement_timeout = '20s';

SELECT cron.unschedule('cron-token-expiry')
 WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cron-token-expiry');
