-- Replace Documenso e-signature with in-app signature pad and HTML contracts
-- Adds signature image storage, audit fields, and HTML content while preserving legacy columns for rollback safety

-- Documents: add HTML content for WYSIWYG-created contracts
ALTER TABLE documents ADD COLUMN IF NOT EXISTS html_content TEXT;

-- Document signatures: add new audit fields (signed_pdf_path already exists from migration 00103)
ALTER TABLE document_signatures ADD COLUMN IF NOT EXISTS signature_image_path TEXT;
ALTER TABLE document_signatures ADD COLUMN IF NOT EXISTS signed_pdf_path TEXT;
ALTER TABLE document_signatures ADD COLUMN IF NOT EXISTS legal_name TEXT;
ALTER TABLE document_signatures ADD COLUMN IF NOT EXISTS user_agent TEXT;

-- Legacy Documenso columns remain in place for rollback and phased cutover safety.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'document_signatures_document_id_user_id_key'
      AND conrelid = 'document_signatures'::regclass
  ) THEN
    ALTER TABLE document_signatures
      ADD CONSTRAINT document_signatures_document_id_user_id_key UNIQUE (document_id, user_id);
  END IF;
END $$;

-- Storage bucket for signature images (if not exists)
INSERT INTO storage.buckets (id, name, public)
VALUES ('signatures', 'signatures', false)
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public;

-- RLS: members can upload their own signatures
DROP POLICY IF EXISTS "signatures_member_upload" ON storage.objects;
CREATE POLICY "signatures_member_upload"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'signatures' AND (storage.foldername(name))[1] = auth.uid()::text);

-- RLS: members can read their own signatures
DROP POLICY IF EXISTS "signatures_member_read" ON storage.objects;
CREATE POLICY "signatures_member_read"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (bucket_id = 'signatures' AND (storage.foldername(name))[1] = auth.uid()::text);

-- RLS: admins can read all signatures
DROP POLICY IF EXISTS "signatures_admin_read" ON storage.objects;
CREATE POLICY "signatures_admin_read"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'signatures'
    AND EXISTS (
      SELECT 1 FROM profiles WHERE id = auth.uid() AND role IN ('admin', 'super_admin')
    )
  );
