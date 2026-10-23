-- Member photo export jobs
-- Queue-backed ZIP exports are requested from the admin UI and processed by
-- the photo-export-drain Edge Function invoked by Supabase Cron.

CREATE EXTENSION IF NOT EXISTS pgmq;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_cron;

CREATE TABLE IF NOT EXISTS public.photo_export_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requested_by_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'processing', 'completed', 'failed')),
  filters jsonb NOT NULL DEFAULT '{}'::jsonb,
  total_members integer NOT NULL DEFAULT 0,
  photos_exported integer NOT NULL DEFAULT 0,
  missing_photos integer NOT NULL DEFAULT 0,
  failed_photos integer NOT NULL DEFAULT 0,
  storage_path text,
  file_name text,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_photo_export_jobs_requested_by_created
  ON public.photo_export_jobs(requested_by_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_photo_export_jobs_status_created
  ON public.photo_export_jobs(status, created_at);

ALTER TABLE public.photo_export_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS photo_export_jobs_admin_select ON public.photo_export_jobs;
CREATE POLICY photo_export_jobs_admin_select
  ON public.photo_export_jobs
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles
      WHERE profiles.id = auth.uid()
        AND profiles.role IN ('admin', 'super_admin')
    )
  );

DROP POLICY IF EXISTS photo_export_jobs_service_manage ON public.photo_export_jobs;
CREATE POLICY photo_export_jobs_service_manage
  ON public.photo_export_jobs
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

DROP TRIGGER IF EXISTS set_photo_export_jobs_updated_at ON public.photo_export_jobs;
CREATE TRIGGER set_photo_export_jobs_updated_at
  BEFORE UPDATE ON public.photo_export_jobs
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at();

INSERT INTO storage.buckets (id, name, public)
VALUES ('photo-exports', 'photo-exports', false)
ON CONFLICT (id) DO UPDATE SET public = false;

DROP POLICY IF EXISTS photo_exports_admin_read ON storage.objects;
CREATE POLICY photo_exports_admin_read
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'photo-exports'
    AND EXISTS (
      SELECT 1
      FROM public.profiles
      WHERE profiles.id = auth.uid()
        AND profiles.role IN ('admin', 'super_admin')
    )
  );

DROP POLICY IF EXISTS photo_exports_service_manage ON storage.objects;
CREATE POLICY photo_exports_service_manage
  ON storage.objects
  FOR ALL
  TO service_role
  USING (bucket_id = 'photo-exports')
  WITH CHECK (bucket_id = 'photo-exports');

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'pgmq' AND p.proname = 'create_queue'
  ) THEN
    PERFORM pgmq.create_queue('photo_export');
  ELSE
    PERFORM pgmq.create('photo_export');
  END IF;
EXCEPTION
  WHEN duplicate_table THEN NULL;
  WHEN unique_violation THEN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.photo_export_queue_send(payload jsonb)
RETURNS bigint
LANGUAGE sql
SECURITY DEFINER
SET search_path = pgmq, public, pg_temp
AS $$
  SELECT pgmq.send('photo_export', payload);
$$;

REVOKE ALL ON FUNCTION public.photo_export_queue_send(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.photo_export_queue_send(jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.photo_export_queue_read(n integer DEFAULT 1)
RETURNS TABLE (
  msg_id bigint,
  read_ct integer,
  enqueued_at timestamp with time zone,
  vt timestamp with time zone,
  message jsonb
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = pgmq, public, pg_temp
AS $$
  -- Photo ZIP exports can exceed the default queue visibility timeout.
  SELECT msg_id, read_ct, enqueued_at, vt, message
  FROM pgmq.read('photo_export', 3600, n);
$$;

REVOKE ALL ON FUNCTION public.photo_export_queue_read(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.photo_export_queue_read(integer) TO service_role;

CREATE OR REPLACE FUNCTION public.photo_export_queue_delete(msg_id bigint)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = pgmq, public, pg_temp
AS $$
  SELECT pgmq.delete('photo_export', msg_id);
$$;

REVOKE ALL ON FUNCTION public.photo_export_queue_delete(bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.photo_export_queue_delete(bigint) TO service_role;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.photo_export_jobs;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'photo-export-drain-worker') THEN
    PERFORM cron.unschedule('photo-export-drain-worker');
  END IF;
END $$;

SELECT cron.schedule(
  'photo-export-drain-worker',
  '* * * * *',
  $$
  -- The Edge Function acquires the photo-export-drain sync lock, so overlapping
  -- cron invocations skip instead of processing the queue concurrently.
  DO $job$
  DECLARE
    supabase_url text := (
      SELECT decrypted_secret
      FROM   vault.decrypted_secrets
      WHERE  name = 'supabase_url'
      LIMIT  1
    );
    cron_secret  text := (
      SELECT decrypted_secret
      FROM   vault.decrypted_secrets
      WHERE  name = 'cron_secret'
      LIMIT  1
    );
  BEGIN
    IF supabase_url IS NULL OR cron_secret IS NULL THEN
      RAISE WARNING 'photo-export-drain-worker: supabase_url or cron_secret not set in Vault - skipping';
      RETURN;
    END IF;

    PERFORM net.http_post(
      url              := supabase_url || '/functions/v1/photo-export-drain',
      headers          := jsonb_build_object(
                            'Content-Type',  'application/json',
                            'Authorization', 'Bearer ' || cron_secret
                          ),
      body             := '{}'::jsonb,
      timeout_milliseconds := 300000
    );
  END $job$;
  $$
);
