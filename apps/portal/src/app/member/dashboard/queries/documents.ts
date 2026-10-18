import { dbAdmin } from "@playa-os/db/client";
import { documentSignatures, documents } from "@playa-os/db/schema";
import { SIGNABLE_DOCUMENT_TYPES } from "@playa-os/portal-data/documents/document-types";
import { and, eq, inArray, isNotNull } from "drizzle-orm";

/**
 * Active signable documents + the rows in `document_signatures` for this
 * member. Caller composes via `mapPendingDocuments` selector.
 */
export async function fetchRequiredAndSignedDocs(
  userId: string,
  orgId: string,
  year: number,
): Promise<{
  required: Array<{ id: string; name: string }>;
  signed: Array<{ documentId: string }>;
}> {
  const [required, signed] = await Promise.all([
    dbAdmin.query.documents.findMany({
      where: and(
        inArray(documents.documentType, SIGNABLE_DOCUMENT_TYPES),
        eq(documents.isActive, true),
        isNotNull(documents.publishedAt),
        eq(documents.orgId, orgId),
        eq(documents.year, year),
      ),
      columns: { id: true, name: true },
    }),
    dbAdmin.query.documentSignatures.findMany({
      where: and(eq(documentSignatures.userId, userId), eq(documentSignatures.orgId, orgId)),
      columns: { documentId: true },
    }),
  ]);
  return { required, signed };
}
