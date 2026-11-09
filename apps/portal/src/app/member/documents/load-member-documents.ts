import { dbAdmin } from "@playa-os/db/client";
import { documentSignatures, documents, profiles } from "@playa-os/db/schema";
import { memberOwnsSignature, resolveSigningTarget } from "@playa-os/portal-data/documents/event-signature";
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";

import { memberDocumentScope, memberPastResourceScope } from "@/lib/member-document-scope";
import type { RenderableEventScope } from "@/lib/request-event-scope";

import {
  type EventSigningContext,
  groupPastDocumentsByYear,
  selectRequiredDocuments,
  selectResourceDocuments,
  toMemberDocuments,
} from "./selectors";
import type { MemberDocument, MemberDocumentsData } from "./types";

/**
 * Load and shape every document the member documents page renders for a rendered scope (ADR-132):
 * the scope's current required + resource documents (with the member's signatures), read-only
 * past-year resource groups, and the signer's name.
 *
 * Signatures are read by the loaded document ids, with their event: the member's own, and an embed
 * signature on their application. Each row carries the signature it shows, so the viewer and the
 * signed-PDF route open that signature, not another on the same document. On an event page an event-less
 * (legacy or reusable) document counts as signed only through a signature for that event, as event
 * readiness reads it (playa-0i3qp.11.49): an older signature asks for a re-sign, and a member with no
 * application to the event cannot sign it there (toMemberDocuments). Event documents and the annual
 * path match any signature on the document.
 */
export async function getMemberDocumentsData(
  orgId: string,
  profileId: string,
  scope: RenderableEventScope,
): Promise<MemberDocumentsData> {
  const [profileData, transformedDocuments, pastDocsRaw] = await Promise.all([
    dbAdmin.query.profiles.findFirst({
      where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
      columns: { name: true },
    }),
    getMemberScopeDocuments(orgId, profileId, scope),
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
  const requiredDocuments = selectRequiredDocuments(transformedDocuments);
  const resourceDocuments = selectResourceDocuments(transformedDocuments);
  const pastYearGroups = groupPastDocumentsByYear(pastDocsRaw);

  return { requiredDocuments, resourceDocuments, pastYearGroups, signerName, year: scope.year };
}

/**
 * Every active, published document of the rendered scope, shaped with the member's signature state
 * (see getMemberDocumentsData). Shared by the documents page and `GET /api/member/documents`, so
 * the mobile list and the page agree on what counts as signed (playa-0i3qp.11.55).
 */
export async function getMemberScopeDocuments(
  orgId: string,
  profileId: string,
  scope: RenderableEventScope,
): Promise<MemberDocument[]> {
  const activeDocuments = await dbAdmin.query.documents.findMany({
    where: and(
      memberDocumentScope(orgId, scope),
      eq(documents.isActive, true),
      isNotNull(documents.publishedAt),
      eq(documents.orgId, orgId),
    ),
    orderBy: [desc(documents.documentType)],
  });

  const documentIds = activeDocuments.map((d) => d.id);
  const signedDocsRaw =
    documentIds.length > 0
      ? await dbAdmin.query.documentSignatures.findMany({
          where: and(
            inArray(documentSignatures.documentId, documentIds),
            // The member's own, or an embed signature on their application (playa-0i3qp.11.49).
            memberOwnsSignature(orgId, profileId),
            eq(documentSignatures.orgId, orgId),
          ),
          columns: { id: true, documentId: true, signedAt: true, eventId: true, signedPdfPath: true },
        })
      : [];
  const eventContext = await eventSigningContext(orgId, profileId, scope, activeDocuments);

  // Render each document's placeholders in its own year, as documentWaiverScope does for the signed
  // PDF: its stamped year, else its event's comparison year. Every event document here belongs to the
  // scope's event, whose comparison year is scope.year.
  const waiverYears = new Map(activeDocuments.map((d) => [d.id, d.year ?? scope.year]));
  return toMemberDocuments(activeDocuments, signedDocsRaw, eventContext).map((d) => ({
    ...d,
    waiver_year: waiverYears.get(d.id) ?? scope.year,
  }));
}

/**
 * The event context for shaping event-less documents on an event page, or undefined on the annual
 * path. The member's application to the event is read only when an event-less document is listed.
 */
async function eventSigningContext(
  orgId: string,
  profileId: string,
  scope: RenderableEventScope,
  activeDocuments: { eventId: string | null }[],
): Promise<EventSigningContext | undefined> {
  if (scope.kind !== "event") return undefined;
  const eventId = scope.event.id;
  if (!activeDocuments.some((d) => !d.eventId)) return { eventId, hasApplication: false };
  const target = await resolveSigningTarget(orgId, profileId, null, eventId);
  return { eventId, hasApplication: target.kind === "event_application" };
}
