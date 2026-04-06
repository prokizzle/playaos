-- 022-native-signing.sql
-- Native document signing: extend schema for signature capture + waiver content

-- Add signature capture columns to document_signatures
ALTER TABLE document_signatures
  ADD COLUMN IF NOT EXISTS signature_image_path text,
  ADD COLUMN IF NOT EXISTS signature_type text NOT NULL DEFAULT 'checkbox',
  ADD COLUMN IF NOT EXISTS signer_name text;

-- Add constraint for signature_type
ALTER TABLE document_signatures
  ADD CONSTRAINT document_signatures_signature_type_check
  CHECK (signature_type = ANY (ARRAY['checkbox'::text, 'drawn'::text, 'typed'::text]));

-- Add structured content + source to documents
ALTER TABLE documents
  ADD COLUMN IF NOT EXISTS content jsonb,
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'uploaded',
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;

-- Add constraint for document source
ALTER TABLE documents
  ADD CONSTRAINT documents_source_check
  CHECK (source = ANY (ARRAY['uploaded'::text, 'generated'::text]));

-- Expand document_type to include 'waiver' and 'culture_contract'
ALTER TABLE documents
  DROP CONSTRAINT IF EXISTS documents_document_type_check;

ALTER TABLE documents
  ADD CONSTRAINT documents_document_type_check
  CHECK (document_type = ANY (ARRAY[
    'required'::text,
    'resource'::text,
    'waiver'::text,
    'culture_contract'::text
  ]));

-- Waiver templates table — system-provided starter templates
CREATE TABLE IF NOT EXISTS waiver_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  description text,
  category text NOT NULL,
  content jsonb NOT NULL,
  is_system boolean NOT NULL DEFAULT true,
  org_id uuid REFERENCES organizations(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Category constraint
ALTER TABLE waiver_templates
  ADD CONSTRAINT waiver_templates_category_check
  CHECK (category = ANY (ARRAY[
    'liability'::text,
    'photo_release'::text,
    'code_of_conduct'::text,
    'medical_consent'::text,
    'vehicle_responsibility'::text,
    'culture_contract'::text
  ]));

CREATE INDEX IF NOT EXISTS idx_waiver_templates_category ON waiver_templates(category);
CREATE INDEX IF NOT EXISTS idx_waiver_templates_org ON waiver_templates(org_id);
