import { eventOrSharedYearRows } from "@playa-os/db";
import { applications, documents } from "@playa-os/db/schema";
import { type SQL, type SQLWrapper, sql } from "drizzle-orm";

import type { ResolvedReadScope } from "../org/resolved-read-scope";

/**
 * The documents a member sees as current for a resolved scope (ADR-132). Callers still filter
 * `orgId`, `isActive` and `publishedAt`, and any document-type narrowing, on the row itself.
 *
 * - Event A: A's own documents, plus the event-less documents of A's year
 *   (`eventOrSharedYearRows`, the rule the admin document list and the embed waiver read use).
 *   An event-less document of any type, required, waiver and culture contract included, is
 *   reusable: it serves every event of its year and is signed per event (playa-0i3qp.11.101).
 *   Another event's documents never match.
 * - Annual (the year has no event): event-less documents of that year only.
 *
 * Caveat: `event_id IS NULL` also covers rows still pending classification by the event backfill
 * (the column comment in migration 20261029214053). Such a row reads as reusable until the
 * backfill stamps it with an event.
 *
 * Signatures are not scoped here. Each caller reads them by the loaded document ids, and on an
 * event counts only a signature made for that event (playa-0i3qp.11.49), so event A's signature
 * on a reusable waiver never satisfies event B.
 */
export function memberDocumentScope(scope: ResolvedReadScope): SQL {
  if (scope.kind === "annual") {
    return sql`(${documents.eventId} is null and ${documents.year} = ${scope.year})`;
  }
  return eventOrSharedYearRows(documents, scope.eventId, scope.year);
}

/**
 * The documents a member must sign for a resolved scope: {@link memberDocumentScope}, except that on
 * an event the year's event-less documents count only for a member who holds an application to that
 * event. That is the population `resolveSigningTarget` can sign one for: the signature trigger takes
 * its event from the document or the application, so a member with no application to the event (a
 * self-registered participant) gets `needs_event_waiver` and could never clear the requirement.
 * Such a member is asked only for the event's own documents. Signing an event-less document without
 * an application is tracked in playa-0i3qp.11.106.
 *
 * The documents page keeps listing them (`memberDocumentScope`) with the NEEDS_EVENT_WAIVER note.
 * The subquery names `applications` with a fixed alias: a relational `findMany` re-aliases every
 * drizzle column in its WHERE to the root table.
 */
export function memberRequiredDocumentScope(orgId: string, profileId: string, scope: ResolvedReadScope): SQL {
  if (scope.kind === "annual") return memberDocumentScope(scope);
  return eventRequiredDocumentSql(documents, { orgId, eventId: scope.eventId, year: scope.year, profileId });
}

/**
 * The event arm of {@link memberRequiredDocumentScope} over any documents row: the event's own
 * documents, plus the event-less documents of `year` for a member who holds an application to the
 * event. The per-member gate, the member reads and the bulk readiness SQL (`gates/bulk.ts`, with
 * raw aliases and `p.id`) share it, so the admin report and the member gate agree.
 */
export function eventRequiredDocumentSql(
  doc: { eventId: SQLWrapper; year: SQLWrapper },
  rule: { orgId: string; eventId: string; year: number | SQLWrapper; profileId: string | SQLWrapper },
): SQL {
  const holdsApplication = sql`exists (select 1 from ${applications} as gate_app where gate_app.org_id = ${rule.orgId} and gate_app.event_id = ${rule.eventId} and gate_app.user_id = ${rule.profileId})`;
  return sql`(${doc.eventId} = ${rule.eventId} or (${doc.eventId} is null and ${doc.year} = ${rule.year} and ${holdsApplication}))`;
}
