import { documents } from "@playa-os/db/schema";
import { memberDocumentScope as resolvedMemberDocumentScope } from "@playa-os/portal-data/documents/member-document-scope";
import { type SQL, sql } from "drizzle-orm";

import type { RenderableEventScope } from "./request-event-scope";

export { EVENT_KEYED_DOCUMENT_TYPES } from "@playa-os/portal-data/documents/member-document-scope";

/**
 * The documents a member sees as current for a rendered scope. The rule lives in portal-data
 * (`memberDocumentScope`) so the v1 member bootstrap and mobile dashboard apply the same one.
 */
export function memberDocumentScope(orgId: string, scope: RenderableEventScope): SQL {
  return resolvedMemberDocumentScope(
    orgId,
    scope.kind === "event" ? { kind: "event", eventId: scope.event.id, year: scope.year } : scope,
  );
}

/**
 * Read-only past resources for a rendered scope: reusable event-less resources from years before the
 * scope's year. Event-owned resources never show here, on either path. Callers still filter `orgId`,
 * `isActive` and `publishedAt`.
 */
export function memberPastResourceScope(scope: RenderableEventScope): SQL {
  return sql`(${documents.documentType} = ${"resource"} and ${documents.eventId} is null and ${documents.year} < ${scope.year})`;
}
