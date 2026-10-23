CREATE TYPE public.photo_export_job_status AS ENUM ('queued', 'processing', 'completed', 'failed');

ALTER TABLE public.photo_export_jobs
  DROP CONSTRAINT IF EXISTS photo_export_jobs_status_check;

ALTER TABLE public.photo_export_jobs
  ALTER COLUMN status DROP DEFAULT,
  ALTER COLUMN status TYPE public.photo_export_job_status USING status::public.photo_export_job_status,
  ALTER COLUMN status SET DEFAULT 'queued'::public.photo_export_job_status;
