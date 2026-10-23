-- Add Documenso e-signature fields to documents and document_signatures tables

-- Documents: link to Documenso template and flag for e-signature requirement
ALTER TABLE documents ADD COLUMN documenso_template_id TEXT;
ALTER TABLE documents ADD COLUMN requires_esignature BOOLEAN DEFAULT false;

-- Document signatures: store Documenso envelope reference and signed PDF
ALTER TABLE document_signatures ADD COLUMN signed_pdf_path TEXT;
ALTER TABLE document_signatures ADD COLUMN documenso_document_id TEXT;
