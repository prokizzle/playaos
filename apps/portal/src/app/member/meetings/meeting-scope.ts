import { meetings } from "@playa-os/db/schema";
import { type SQL, sql } from "drizzle-orm";

import type { RenderableEventScope } from "@/lib/request-event-scope";

/**
 * The meetings that belong to a rendered scope (ADR-132). Callers still filter `orgId` and
 * `isActive` on the meeting itself; this only picks the event or the year.
 *
 * - Event: meetings keyed to the event, plus legacy event-less meetings from the camp year the
 *   event was migrated from (ADR-128 provenance, `legacy_camp_year_details`). The provenance lookup
 *   is scoped to the org and the event, so another event of the same year never sees them.
 * - Annual (the year has no event): event-less meetings of that year only.
 *
 * The subquery's columns are raw text on purpose: a relational `findFirst` re-aliases every drizzle
 * column in its WHERE to the root table, which would point `legacy_camp_year_details` columns at
 * `meetings`.
 */
export function meetingScopeCondition(orgId: string, scope: RenderableEventScope): SQL {
  if (scope.kind === "annual") {
    return sql`(${meetings.eventId} is null and ${meetings.year} = ${scope.year})`;
  }
  const eventId = scope.event.id;
  return sql`(${meetings.eventId} = ${eventId} or (${meetings.eventId} is null and exists (
    select 1 from legacy_camp_year_details lcy
    where lcy.org_id = ${orgId} and lcy.event_id = ${eventId} and lcy.source_year = ${meetings.year}
  )))`;
}
