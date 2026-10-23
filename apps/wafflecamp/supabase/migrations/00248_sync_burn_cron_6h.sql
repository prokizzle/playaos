-- Increase sync-burn-data cron frequency to every 6 hours as the burn approaches.
-- Replaces the daily schedule (0 6 * 6-9 *) with every-6h (0 */6 * 6-9 *).
-- Auth switches from service role key to a dedicated SYNC_CRON_SECRET edge function secret.
--
-- Prerequisites:
--   SELECT vault.create_secret('<SYNC_CRON_SECRET>', 'sync_burn_cron_secret');
--   SELECT vault.create_secret('https://<project-ref>.supabase.co', 'supabase_url');
--   supabase secrets set SYNC_CRON_SECRET=<same value as sync_burn_cron_secret>

SELECT cron.unschedule('sync-burn-data-daily')
WHERE EXISTS (
  SELECT 1
  FROM cron.job
  WHERE jobname = 'sync-burn-data-daily'
);

SELECT cron.unschedule('sync-burn-data-6h')
WHERE EXISTS (
  SELECT 1
  FROM cron.job
  WHERE jobname = 'sync-burn-data-6h'
);

SELECT cron.schedule(
  'sync-burn-data-6h',
  '0 */6 * 6-9 *',
  $$
  DO $job$
  DECLARE
    supabase_url text := (
      SELECT decrypted_secret
      FROM   vault.decrypted_secrets
      WHERE  name = 'supabase_url'
      LIMIT  1
    );
    cron_secret text := (
      SELECT decrypted_secret
      FROM   vault.decrypted_secrets
      WHERE  name = 'sync_burn_cron_secret'
      LIMIT  1
    );
  BEGIN
    IF supabase_url IS NULL OR cron_secret IS NULL THEN
      RAISE WARNING 'sync-burn-data-6h: supabase_url or sync_burn_cron_secret not set in Vault — skipping';
      RETURN;
    END IF;

    PERFORM net.http_post(
      url := supabase_url || '/functions/v1/sync-burn-data',
      headers := jsonb_build_object(
        'Authorization', 'Bearer ' || cron_secret,
        'Content-Type', 'application/json'
      ),
      body := '{}'::jsonb
    );
  END $job$;
  $$
);
