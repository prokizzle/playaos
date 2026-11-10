import { type SQL, sql } from "drizzle-orm";

import { meetings } from "../schema/meetings";

/** Which meetings a surface reads (ADR-132): one event's, or an annual year's. */
export type MeetingScope = { kind: "event"; eventId: string } | { kind: "annual"; year: number };

/**
 * The one meeting scope rule (playa-0i3qp.11.22), used by the admin meetings page, the member
 * meetings page and `GET /api/v1/meetings`. Callers still filter `orgId` and `isActive` on the
 * meeting itself; this only picks the event or the year.
 *
 * - Event: meetings keyed to the event, plus legacy event-less meetings from the camp year the
 *   event was migrated from (ADR-128 provenance, `legacy_camp_year_details`). The provenance lookup
 *   is bound to the org and the event, so another event of the same year never sees them, and an
 *   event with no provenance row shows only its own meetings.
 * - Annual (the year has no event): event-less meetings of that year only.
 *
 * The subquery's columns are raw text on purpose: a relational `findMany` re-aliases every drizzle
 * column in its WHERE to the root table, which would point `legacy_camp_year_details` columns at
 * `meetings`.
 */
export function meetingScopeCondition(orgId: string, scope: MeetingScope): SQL {
  if (scope.kind === "annual") {
    return sql`(${meetings.eventId} is null and ${meetings.year} = ${scope.year})`;
  }
  return sql`(${meetings.eventId} = ${scope.eventId} or (${meetings.eventId} is null and exists (
    select 1 from legacy_camp_year_details lcy
    where lcy.org_id = ${orgId} and lcy.event_id = ${scope.eventId} and lcy.source_year = ${meetings.year}
  )))`;
}
