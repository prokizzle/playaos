-- Add external_url column to documents table
ALTER TABLE documents ADD COLUMN external_url text;

-- file_path and external_url are mutually exclusive
-- (both can be null for e-signature-only documents)
ALTER TABLE documents ADD CONSTRAINT documents_file_or_url_check
  CHECK (NOT (file_path IS NOT NULL AND external_url IS NOT NULL));
