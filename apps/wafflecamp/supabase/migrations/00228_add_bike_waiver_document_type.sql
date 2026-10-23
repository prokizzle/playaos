-- Allow bike_waiver document type (bike rental liability; used by member bikes flow).
ALTER TABLE public.documents
  DROP CONSTRAINT IF EXISTS documents_document_type_check;

ALTER TABLE public.documents
  ADD CONSTRAINT documents_document_type_check
  CHECK (document_type IN ('required', 'resource', 'bike_waiver'));
