import { dbAdmin } from "@playa-os/db/client";
import { documentSignatures, documents } from "@playa-os/db/schema";
import { SIGNABLE_DOCUMENT_TYPES } from "@playa-os/portal-data/documents/document-types";
import { memberOwnsSignature } from "@playa-os/portal-data/documents/event-signature";
import { and, eq, inArray, isNotNull } from "drizzle-orm";

import { memberRequiredDocumentScope } from "@/lib/member-document-scope";
import type { RenderableEventScope } from "@/lib/request-event-scope";

/**
 * Active signable documents in the rendered scope + this member's signatures on them. Caller
 * composes via `mapPendingDocuments` selector.
 *
 * The documents are the ones the member must sign (`memberRequiredDocumentScope`): the documents
 * page's rule, except that on an event the year's event-less documents count only for a member with
 * an application to the event, since only they can sign one for it (playa-0i3qp.11.101). Signatures match by the loaded document ids. On an event page an
 * event-less (legacy or reusable) document counts as signed only through a signature for that event,
 * as event readiness reads it (playa-0i3qp.11.49); event documents and the annual path match any
 * signature on the document.
 */
export async function fetchRequiredAndSignedDocs(
  userId: string,
  orgId: string,
  scope: RenderableEventScope,
): Promise<{
  required: Array<{ id: string; name: string }>;
  signed: Array<{ documentId: string }>;
}> {
  const required = await dbAdmin.query.documents.findMany({
    where: and(
      inArray(documents.documentType, SIGNABLE_DOCUMENT_TYPES),
      eq(documents.isActive, true),
      isNotNull(documents.publishedAt),
      eq(documents.orgId, orgId),
      memberRequiredDocumentScope(orgId, userId, scope),
    ),
    columns: { id: true, name: true, eventId: true },
  });
  if (required.length === 0) return { required: [], signed: [] };

  const signed = await dbAdmin.query.documentSignatures.findMany({
    where: and(
      memberOwnsSignature(orgId, userId),
      eq(documentSignatures.orgId, orgId),
      inArray(
        documentSignatures.documentId,
        required.map((doc) => doc.id),
      ),
    ),
    columns: { documentId: true, eventId: true },
  });
  const eventLessIds = new Set(required.filter((doc) => !doc.eventId).map((doc) => doc.id));
  const renderedEventId = scope.kind === "event" ? scope.event.id : null;
  const counts = (sig: { documentId: string; eventId: string | null }) =>
    !renderedEventId || !eventLessIds.has(sig.documentId) || sig.eventId === renderedEventId;
  return {
    required: required.map(({ id, name }) => ({ id, name })),
    signed: signed.filter(counts).map(({ documentId }) => ({ documentId })),
  };
}
