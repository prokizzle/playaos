-- PLA-488: relax document_signatures to support embed-anonymous applicants.
--
-- The existing schema requires `user_id NOT NULL` and `UNIQUE (document_id,
-- user_id)`. Both assume a member-portal flow where the signer is an
-- authenticated profile. The new embed sign endpoint (PLA-488) lets external
-- applicants sign waivers before a profile exists — they anchor on
-- `application_id` instead.
--
-- Invariant: every row keeps at least one anchor (member profile and/or
-- application). A CHECK constraint enforces this. The existing unique
-- constraint splits into two partial unique indexes so each anchor's
-- one-sign-per-document rule is preserved independently.
--
-- All existing rows are member-anchored (user_id set) so they satisfy the
-- new CHECK without backfill.

ALTER TABLE document_signatures
  ALTER COLUMN user_id DROP NOT NULL,
  ADD COLUMN application_id uuid REFERENCES applications(id) ON DELETE CASCADE;

ALTER TABLE document_signatures
  ADD CONSTRAINT document_signatures_anchor_chk
    CHECK (user_id IS NOT NULL OR application_id IS NOT NULL);

-- Replace the existing unique(document_id, user_id) constraint with two
-- partial unique indexes. Constraint name comes from the schema dump:
-- document_signatures_document_id_user_id_key.
ALTER TABLE document_signatures
  DROP CONSTRAINT IF EXISTS document_signatures_document_id_user_id_key;

CREATE UNIQUE INDEX document_signatures_doc_user_uq
  ON document_signatures (document_id, user_id) WHERE user_id IS NOT NULL;

CREATE UNIQUE INDEX document_signatures_doc_application_uq
  ON document_signatures (document_id, application_id) WHERE application_id IS NOT NULL;

CREATE INDEX idx_document_signatures_application
  ON document_signatures (application_id) WHERE application_id IS NOT NULL;

-- Storage buckets for signature images (PNG) and the generated signed PDFs.
-- Both private; existing /api/{member,admin}/documents/signed-pdf endpoints
-- already auth-gate downloads, so no per-bucket RLS policy is added here.
INSERT INTO storage.buckets (id, name, public)
VALUES ('signature-images', 'signature-images', false)
ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, public = EXCLUDED.public;

INSERT INTO storage.buckets (id, name, public)
VALUES ('signed-pdfs', 'signed-pdfs', false)
ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, public = EXCLUDED.public;
