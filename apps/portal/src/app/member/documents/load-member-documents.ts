import { dbAdmin } from "@playa-os/db/client";
import { documentSignatures, documents, profiles } from "@playa-os/db/schema";
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";

import { memberDocumentScope, memberPastResourceScope } from "@/lib/member-document-scope";
import type { RenderableEventScope } from "@/lib/request-event-scope";

import {
  groupPastDocumentsByYear,
  selectRequiredDocuments,
  selectResourceDocuments,
  toMemberDocuments,
} from "./selectors";
import type { MemberDocumentsData } from "./types";

/**
 * Load and shape every document the member documents page renders for a rendered scope (ADR-132):
 * the scope's current required + resource documents (with the member's signatures), read-only
 * past-year resource groups, and the signer's name.
 *
 * Signatures match the loaded documents by id, with no event predicate: a signature on a reusable or
 * legacy event-less document carries no event, and filtering by the event would show it pending.
 */
export async function getMemberDocumentsData(
  orgId: string,
  profileId: string,
  scope: RenderableEventScope,
): Promise<MemberDocumentsData> {
  const [profileData, activeDocuments, pastDocsRaw] = await Promise.all([
    dbAdmin.query.profiles.findFirst({
      where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
      columns: { name: true },
    }),
    dbAdmin.query.documents.findMany({
      where: and(
        memberDocumentScope(orgId, scope),
        eq(documents.isActive, true),
        isNotNull(documents.publishedAt),
        eq(documents.orgId, orgId),
      ),
      orderBy: [desc(documents.documentType)],
    }),
    // Past resources are read-only, so they need no signatures.
    dbAdmin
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
          memberPastResourceScope(scope),
          eq(documents.isActive, true),
          isNotNull(documents.publishedAt),
          eq(documents.orgId, orgId),
        ),
      )
      .orderBy(desc(documents.year)),
  ]);
  const signerName = profileData?.name ?? "";

  const documentIds = activeDocuments.map((d) => d.id);
  const signedDocsRaw =
    documentIds.length > 0
      ? await dbAdmin.query.documentSignatures.findMany({
          where: and(
            inArray(documentSignatures.documentId, documentIds),
            eq(documentSignatures.userId, profileId),
            eq(documentSignatures.orgId, orgId),
          ),
          columns: { documentId: true, signedAt: true },
        })
      : [];

  // Render each document's placeholders in its own year, as documentWaiverScope does for the signed
  // PDF: its stamped year, else its event's comparison year. Every event document here belongs to the
  // scope's event, whose comparison year is scope.year.
  const waiverYears = new Map(activeDocuments.map((d) => [d.id, d.year ?? scope.year]));
  const transformedDocuments = toMemberDocuments(activeDocuments, signedDocsRaw).map((d) => ({
    ...d,
    waiver_year: waiverYears.get(d.id) ?? scope.year,
  }));
  const requiredDocuments = selectRequiredDocuments(transformedDocuments);
  const resourceDocuments = selectResourceDocuments(transformedDocuments);
  const pastYearGroups = groupPastDocumentsByYear(pastDocsRaw);

  return { requiredDocuments, resourceDocuments, pastYearGroups, signerName, year: scope.year };
}
