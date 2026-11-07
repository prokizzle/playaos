import { documents } from "@playa-os/db/schema";
import { type SQL, sql } from "drizzle-orm";

import type { RenderableEventScope } from "./request-event-scope";

/**
 * Document types the event backfill keys to an event (ADR-128). Every other type (resources,
 * policies, guides, announcements) stays an org-reusable row with no event.
 */
export const EVENT_KEYED_DOCUMENT_TYPES = ["required", "waiver", "culture_contract"] as const;

const eventKeyedTypes = sql.join(
  EVENT_KEYED_DOCUMENT_TYPES.map((type) => sql`${type}`),
  sql`, `,
);

/**
 * The documents a member sees as current for a rendered scope (ADR-132). Callers still filter
 * `orgId`, `isActive` and `publishedAt`, and any document-type narrowing, on the row itself.
 *
 * - Event A: A's own documents; reusable event-less documents of A's year; and legacy event-less
 *   event-keyed documents (required, waiver, culture contract) of the camp year A was migrated from
 *   (`legacy_camp_year_details` provenance, bound to the org and A). Another event's documents, and
 *   another year's legacy documents, never match.
 * - Annual (the year has no event): event-less documents of that year only.
 *
 * Signatures are not scoped here: a signature on a reusable or legacy document carries no event, so
 * callers match signatures by the loaded document ids instead.
 *
 * The provenance subquery's columns are raw text: a relational `findMany` re-aliases every drizzle
 * column in its WHERE to the root table. The year is raw `sql` for the same reason as the other
 * scope helpers, so no inline year equality appears in the caller.
 */
export function memberDocumentScope(orgId: string, scope: RenderableEventScope): SQL {
  if (scope.kind === "annual") {
    return sql`(${documents.eventId} is null and ${documents.year} = ${scope.year})`;
  }
  const eventId = scope.event.id;
  return sql`(${documents.eventId} = ${eventId}
    or (${documents.eventId} is null and ${documents.documentType} not in (${eventKeyedTypes}) and ${documents.year} = ${scope.year})
    or (${documents.eventId} is null and ${documents.documentType} in (${eventKeyedTypes}) and exists (
      select 1 from legacy_camp_year_details lcy
      where lcy.org_id = ${orgId} and lcy.event_id = ${eventId} and lcy.source_year = ${documents.year}
    )))`;
}

/**
 * Read-only past resources for a rendered scope: reusable event-less resources from years before the
 * scope's year. Event-owned resources never show here, on either path. Callers still filter `orgId`,
 * `isActive` and `publishedAt`.
 */
export function memberPastResourceScope(scope: RenderableEventScope): SQL {
  return sql`(${documents.documentType} = ${"resource"} and ${documents.eventId} is null and ${documents.year} < ${scope.year})`;
}
