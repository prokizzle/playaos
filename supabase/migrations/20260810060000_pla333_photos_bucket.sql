-- PLA-333: ensure profile-photo bucket exists with member-scoped storage policies.
-- Uploads already go to bucket "photos" via portal profile actions (Supabase Storage,
-- not R2). Image transforms (render/image) require a public bucket on Pro plan;
-- UI discovery is still behind portal auth. Writes require authenticated session.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'photos',
  'photos',
  true,
  5242880, -- 5 MiB
  ARRAY['image/jpeg', 'image/png', 'image/webp']::text[]
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Authenticated camp members may read photos (directory / avatars).
DROP POLICY IF EXISTS photos_select_authenticated ON storage.objects;
CREATE POLICY photos_select_authenticated
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (bucket_id = 'photos');

-- Authenticated users may upload / update / delete in the photos bucket.
-- Path convention: `{profileUserId}.{ext}` (see uploadPhoto server action).
-- Further per-user ownership is enforced by the server action (dbAdmin + auth).
DROP POLICY IF EXISTS photos_insert_authenticated ON storage.objects;
CREATE POLICY photos_insert_authenticated
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'photos');

DROP POLICY IF EXISTS photos_update_authenticated ON storage.objects;
CREATE POLICY photos_update_authenticated
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (bucket_id = 'photos')
  WITH CHECK (bucket_id = 'photos');

DROP POLICY IF EXISTS photos_delete_authenticated ON storage.objects;
CREATE POLICY photos_delete_authenticated
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (bucket_id = 'photos');
