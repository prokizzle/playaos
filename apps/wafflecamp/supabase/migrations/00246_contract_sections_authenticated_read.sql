-- contract_sections previously had only `contract_sections_admin_all`, which
-- blocked authenticated members from reading section bodies. The member layout
-- and /member/documents page render contracts from these sections when the
-- parent document has NULL html_content, so members were seeing empty contracts
-- (and signing them blind). Add a SELECT policy mirroring documents_read,
-- scoped to active documents to avoid leaking inactive/draft content.

CREATE POLICY contract_sections_authenticated_read ON public.contract_sections
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.documents d
      WHERE d.id = contract_sections.document_id
        AND d.is_active = true
    )
  );
