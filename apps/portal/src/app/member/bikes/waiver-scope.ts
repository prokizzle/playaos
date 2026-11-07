import { dbAdmin } from "@playa-os/db/client";
import { documentSignatures, documents } from "@playa-os/db/schema";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";

import type { RenderableEventScope } from "@/lib/request-event-scope";

/** The rendered scope's bike waiver and whether the member signed it there. */
export interface BikeWaiverStatus {
  /** The scope's published bike waiver, or null when the camp has none for it. */
  documentId: string | null;
  signed: boolean;
}

/**
 * Look up the bike waiver for a rendered scope (ADR-132) and the member's signature on it. Shared by
 * the page and `reserveBike` so both read the same document.
 *
 * - Event: the event's own waiver and a signature keyed to that event.
 * - Annual: an event-less waiver of the scope's year and an event-less signature.
 *
 * The year predicate is raw `sql` so the event path never binds a year.
 */
export async function loadBikeWaiverStatus(
  orgId: string,
  profileId: string,
  scope: RenderableEventScope,
): Promise<BikeWaiverStatus> {
  const waiverDoc = await dbAdmin.query.documents.findFirst({
    where: and(
      eq(documents.documentType, "bike_waiver"),
      eq(documents.isActive, true),
      isNotNull(documents.publishedAt),
      eq(documents.orgId, orgId),
      scope.kind === "event"
        ? eq(documents.eventId, scope.event.id)
        : and(isNull(documents.eventId), sql`${documents.year} = ${scope.year}`),
    ),
    columns: { id: true },
  });
  if (!waiverDoc) return { documentId: null, signed: false };

  const signature = await dbAdmin.query.documentSignatures.findFirst({
    where: and(
      eq(documentSignatures.documentId, waiverDoc.id),
      eq(documentSignatures.userId, profileId),
      eq(documentSignatures.orgId, orgId),
      scope.kind === "event" ? eq(documentSignatures.eventId, scope.event.id) : isNull(documentSignatures.eventId),
    ),
    columns: { id: true },
  });
  return { documentId: waiverDoc.id, signed: Boolean(signature) };
}
