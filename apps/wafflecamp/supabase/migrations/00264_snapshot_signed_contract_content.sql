ALTER TABLE public.document_signatures
  ADD COLUMN IF NOT EXISTS signed_html_content text;

COMMENT ON COLUMN public.document_signatures.signed_html_content IS
  'Rendered HTML snapshot used when creating the signed PDF. Preserves the exact contract terms accepted at sign time for section-based/html contracts.';
