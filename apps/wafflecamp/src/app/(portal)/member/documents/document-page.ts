import type { MemberDocumentPage } from "@playaos/api-client";

import type { DocumentsDomain } from "@/lib/playaos";

/** Keep the frozen backend's record shape outside the public component API. */
export function toMemberDocumentPage(page: Awaited<ReturnType<DocumentsDomain["getMemberPage"]>>): MemberDocumentPage {
  return {
    defaultLegalName: page.defaultLegalName,
    eventId: page.eventId,
    documents: [...page.requiredDocuments, ...page.resourceDocuments].map((document) => ({
      id: document.id,
      name: document.name,
      description: document.description,
      documentType: document.document_type,
      deadline: document.deadline,
      filePath: document.file_path,
      externalUrl: document.external_url ?? null,
      htmlContent: document.html_content,
      isSigned: document.is_signed,
      signedAt: document.signed_at,
      signatureId: document.signature_id,
    })),
    pastYearGroups: page.pastYearGroups.map((group) => ({
      year: group.year,
      documents: group.documents.map((document) => ({
        id: document.id,
        name: document.name,
        description: document.description,
        filePath: document.file_path,
        externalUrl: document.external_url ?? null,
        htmlContent: document.html_content,
        eventId: document.event_id,
        eventName: document.event_name,
      })),
    })),
  };
}
