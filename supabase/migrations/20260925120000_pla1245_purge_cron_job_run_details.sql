-- PLA-1245: pg_cron never prunes cron.job_run_details on its own. With
-- every-minute jobs it grows unbounded — waffles-admin saw 1.4 GB — making any
-- query against it (including the dashboard's Cron page) time out.
--
-- Keep 7 days of run history. cron.schedule upserts by job name, so this is
-- idempotent. Ported from waffles-admin #608.
SELECT cron.schedule(
  'purge-cron-history',
  '0 3 * * *',
  $$DELETE FROM cron.job_run_details WHERE end_time < now() - interval '7 days'$$
);
