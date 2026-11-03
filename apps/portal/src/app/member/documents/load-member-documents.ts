import { dbAdmin } from "@playa-os/db/client";
import { documentSignatures, documents, profiles } from "@playa-os/db/schema";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";
import { and, desc, eq, isNotNull, isNull, lt } from "drizzle-orm";

import {
  groupPastDocumentsByYear,
  selectRequiredDocuments,
  selectResourceDocuments,
  toMemberDocuments,
} from "./selectors";
import type { MemberDocumentsData } from "./types";

/**
 * Load and shape every document the member documents page renders: required +
 * resource documents for the active year (with the member's signatures) plus
 * read-only past-year resource groups, and the signer's name.
 */
export async function getMemberDocumentsData(
  orgId: string,
  profileId: string,
  event?: { id: string; year?: number },
): Promise<MemberDocumentsData> {
  const year = event?.year ?? (await getActiveCampYear(orgId));

  // Fetch profile name for signature
  const profileData = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
    columns: { name: true },
  });
  const signerName = profileData?.name ?? "";

  // Get all active documents with signatures for the current year
  const activeDocuments = await dbAdmin.query.documents.findMany({
    where: and(
      event ? eq(documents.eventId, event.id) : and(eq(documents.year, year), isNull(documents.eventId)),
      eq(documents.isActive, true),
      isNotNull(documents.publishedAt),
      eq(documents.orgId, orgId),
    ),
    orderBy: [desc(documents.documentType)],
  });

  const signedDocsRaw = await dbAdmin.query.documentSignatures.findMany({
    where: and(
      eq(documentSignatures.userId, profileId),
      eq(documentSignatures.orgId, orgId),
      event ? eq(documentSignatures.eventId, event.id) : isNull(documentSignatures.eventId),
    ),
    columns: { documentId: true, signedAt: true },
  });

  const transformedDocuments = toMemberDocuments(activeDocuments, signedDocsRaw);
  const requiredDocuments = selectRequiredDocuments(transformedDocuments);
  const resourceDocuments = selectResourceDocuments(transformedDocuments);

  // Get past year resource documents (read-only, no signatures needed)
  const pastDocsRaw = event
    ? []
    : await dbAdmin
        .select({
          id: documents.id,
          name: documents.name,
          description: documents.description,
          filePath: documents.filePath,
          year: documents.year,
        })
        .from(documents)
        .where(
          and(
            eq(documents.documentType, "resource"),
            eq(documents.isActive, true),
            isNotNull(documents.publishedAt),
            lt(documents.year, year),
            eq(documents.orgId, orgId),
          ),
        )
        .orderBy(desc(documents.year));

  const pastYearGroups = groupPastDocumentsByYear(pastDocsRaw);

  return { requiredDocuments, resourceDocuments, pastYearGroups, signerName, year };
}
