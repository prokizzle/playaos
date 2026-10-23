-- Allow authenticated users to delete signature PNGs under their own folder (needed when DB insert fails after upload)
DROP POLICY IF EXISTS "signatures_member_delete" ON storage.objects;
CREATE POLICY "signatures_member_delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (bucket_id = 'signatures' AND (storage.foldername(name))[1] = auth.uid()::text);
