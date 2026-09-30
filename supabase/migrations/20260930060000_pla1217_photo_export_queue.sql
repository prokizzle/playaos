-- PLA-1217: photo_export pgmq queue + the job row's resolved member set.
--
-- The producer resolves the admin's member filter at request time and stores the
-- ids here, so the Edge consumer (which cannot import @playa-os/portal-data) does
-- not re-implement the filter and the archive matches what the admin saw.
-- Consumer: supabase/functions/process-queue/consumers/photo-export.ts.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE EXTENSION IF NOT EXISTS pgmq;
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

ALTER TABLE public.member_photo_export_jobs
  ADD COLUMN IF NOT EXISTS profile_ids uuid[] NOT NULL DEFAULT '{}'::uuid[];

COMMENT ON COLUMN public.member_photo_export_jobs.profile_ids IS
  'Member profiles resolved from the request filters at request time; the export consumer iterates these.';

DO $$
DECLARE
  q text;
  queues text[] := ARRAY[
    'playaos_photo_export_queue',
    'playaos_photo_export_dlq'
  ];
BEGIN
  FOREACH q IN ARRAY queues LOOP
    IF NOT EXISTS (SELECT 1 FROM pgmq.meta WHERE queue_name = q) THEN
      PERFORM pgmq.create(q);
    END IF;
  END LOOP;
END $$;

SELECT cron.unschedule('process-photo_export')
  WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'process-photo_export');

SELECT cron.schedule(
  'process-photo_export',
  '* * * * *',
  $$SELECT public._invoke_queue_worker('photo_export')$$
);
