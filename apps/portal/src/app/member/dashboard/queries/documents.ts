import { dbAdmin } from "@playa-os/db/client";
import { documentSignatures, documents } from "@playa-os/db/schema";
import { SIGNABLE_DOCUMENT_TYPES } from "@playa-os/portal-data/documents/document-types";
import { and, eq, inArray, isNotNull } from "drizzle-orm";

import { memberDocumentScope } from "@/lib/member-document-scope";
import type { RenderableEventScope } from "@/lib/request-event-scope";

/**
 * Active signable documents in the rendered scope + this member's signatures on them. Caller
 * composes via `mapPendingDocuments` selector.
 *
 * The documents use the member documents page's rule (`memberDocumentScope`), so the dashboard and
 * `/member/documents` never disagree. Signatures match by the loaded document ids, never by event:
 * a signature on a legacy or reusable document carries no event and must still read as signed.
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
      memberDocumentScope(orgId, scope),
    ),
    columns: { id: true, name: true },
  });
  if (required.length === 0) return { required, signed: [] };

  const signed = await dbAdmin.query.documentSignatures.findMany({
    where: and(
      eq(documentSignatures.userId, userId),
      eq(documentSignatures.orgId, orgId),
      inArray(
        documentSignatures.documentId,
        required.map((doc) => doc.id),
      ),
    ),
    columns: { documentId: true },
  });
  return { required, signed };
}
