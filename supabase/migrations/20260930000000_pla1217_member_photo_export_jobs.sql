-- PLA-1217: admin member-photo ZIP export (Waffles parity).
--
-- An admin requests a ZIP of the camp's member photos; a pgmq consumer builds it
-- asynchronously and stores it in the PRIVATE `photo-exports` bucket, and the
-- request returns a short-lived signed download URL. The ZIP is never public:
-- `photos` is a public, 5 MiB, image-only bucket, so exports get their own bucket.
--
-- The job row is the state machine; writes happen via dbAdmin (job consumer) and
-- the request API, so only an admin SELECT policy is defined.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

-- Private bucket for generated export archives. Downloads are auth-gated by the
-- request API and served through signed URLs (mirrors `signed-pdfs` /
-- 20260520005727_pla_488_document_signatures_anchor.sql).
INSERT INTO storage.buckets (id, name, public)
VALUES ('photo-exports', 'photo-exports', false)
ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, public = EXCLUDED.public;

CREATE TABLE IF NOT EXISTS public.member_photo_export_jobs (
  id                     uuid        PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  org_id                 uuid        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  requested_by_profile_id uuid       REFERENCES public.profiles(id) ON DELETE SET NULL,
  status                 text        NOT NULL DEFAULT 'queued',
  filters                jsonb       NOT NULL DEFAULT '{}'::jsonb,
  total_members          integer     NOT NULL DEFAULT 0,
  photos_included        integer     NOT NULL DEFAULT 0,
  photos_missing         integer     NOT NULL DEFAULT 0,
  photos_failed          integer     NOT NULL DEFAULT 0,
  storage_path           text,
  file_name              text        NOT NULL,
  file_size_bytes        bigint,
  error_message          text,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  started_at             timestamptz,
  completed_at           timestamptz,
  CONSTRAINT member_photo_export_jobs_status_check
    CHECK (status = ANY (ARRAY['queued'::text, 'processing'::text, 'completed'::text, 'failed'::text])),
  CONSTRAINT member_photo_export_jobs_counts_check
    CHECK (
      total_members >= 0
      AND photos_included >= 0
      AND photos_missing >= 0
      AND photos_failed >= 0
    )
);

COMMENT ON TABLE public.member_photo_export_jobs IS
  'Admin-requested member-photo ZIP exports (PLA-1217). One row per request; the pgmq photo_export consumer fills counts + storage_path.';
COMMENT ON COLUMN public.member_photo_export_jobs.filters IS
  'Request filters (role, status, attending, search) captured at request time so the archive matches what the admin saw.';
COMMENT ON COLUMN public.member_photo_export_jobs.storage_path IS
  'Object key in the private photo-exports bucket; never a public URL.';

CREATE INDEX IF NOT EXISTS idx_member_photo_export_jobs_org_created
  ON public.member_photo_export_jobs (org_id, created_at DESC);

-- Auto-maintain updated_at (moddatetime extension enabled in 20260508021458).
CREATE TRIGGER handle_updated_at BEFORE UPDATE ON public.member_photo_export_jobs
  FOR EACH ROW EXECUTE FUNCTION moddatetime('updated_at');

ALTER TABLE public.member_photo_export_jobs ENABLE ROW LEVEL SECURITY;

-- Admins may read their camp's export jobs. There is no authenticated write
-- policy: the request API inserts via dbAdmin and the consumer updates via dbAdmin.
CREATE POLICY member_photo_export_jobs_select_admin
  ON public.member_photo_export_jobs
  FOR SELECT TO authenticated
  USING (org_id = public.current_org_id() AND public.current_is_org_admin(org_id));
