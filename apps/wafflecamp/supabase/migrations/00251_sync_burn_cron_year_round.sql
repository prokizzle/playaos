-- Run sync-burn-data every 6h year-round (previously gated to Jun-Sep only).
-- PowerSync goes stale off-season otherwise; camp + art registrations trickle in
-- starting in fall, so we need refresh year-round.
--
-- Preserves the existing job command (including its Authorization header) by
-- reading it from cron.job, instead of restating the bearer secret in this file.

DO $$
DECLARE
  existing_cmd text;
BEGIN
  SELECT command INTO existing_cmd
  FROM cron.job
  WHERE jobname = 'sync-burn-data-6h'
  ORDER BY jobid DESC
  LIMIT 1;

  IF existing_cmd IS NULL THEN
    RAISE EXCEPTION 'sync-burn-data-6h cron job not found; 00248 must run first';
  END IF;

  IF position('sync-burn-data' in existing_cmd) = 0
     OR position('vault.decrypted_secrets' in existing_cmd) = 0
     OR position('sync_burn_cron_secret' in existing_cmd) = 0 THEN
    RAISE EXCEPTION 'sync-burn-data-6h cron job command is not the vault-backed command expected from 00248';
  END IF;

  PERFORM cron.unschedule('sync-burn-data-6h');

  PERFORM cron.schedule(
    'sync-burn-data-6h',
    '0 */6 * * *',
    existing_cmd
  );
END $$;
