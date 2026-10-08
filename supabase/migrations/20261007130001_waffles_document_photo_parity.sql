-- Preserve Waffles document links, signature evidence and original member photos.
SET lock_timeout = '2s';
SET statement_timeout = '20s';

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS profile_photo_original_path text;
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS external_url text;
ALTER TABLE public.document_signatures
  ADD COLUMN IF NOT EXISTS user_agent text,
  ADD COLUMN IF NOT EXISTS signed_content jsonb;

-- Cropped avatars remain capped at 5 MiB at commit; originals may be up to 15 MiB.
-- Only raise a finite limit: a NULL limit means unlimited and must stay that way.
UPDATE storage.buckets SET file_size_limit = 15728640
WHERE id = 'photos' AND file_size_limit IS NOT NULL AND file_size_limit < 15728640;

UPDATE storage.buckets SET file_size_limit = 104857600
WHERE id = 'documents' AND file_size_limit IS NOT NULL AND file_size_limit < 104857600;

-- Add the CHECK NOT VALID so this transaction skips the full-table scan under ACCESS EXCLUSIVE.
-- The VALIDATE runs in its own migration (20261007130011) and so its own transaction: in this
-- one the ACCESS EXCLUSIVE lock from the ALTERs above is held to commit, so validating here
-- would scan under it and save nothing.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'documents_single_file_target' AND conrelid = 'public.documents'::regclass
  ) THEN
    ALTER TABLE public.documents
      ADD CONSTRAINT documents_single_file_target CHECK (file_path IS NULL OR external_url IS NULL) NOT VALID;
  END IF;
END $$;
