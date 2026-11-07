import { adminTeams, legacyCampYearDetails } from "@playa-os/db/schema";
import { type SQL, sql } from "drizzle-orm";

import type { RenderableEventScope } from "@/lib/request-event-scope";

/**
 * The admin teams a rendered scope owns (ADR-132). Shared by the page read and every by-id write so
 * a token for one event can never reach another event's (or the annual path's) teams.
 *
 * - Event path: teams stamped with the event, plus legacy year-keyed teams (no `event_id`) whose
 *   year is this event's camp-year provenance — the same rule as the gate bulk read (ADR-128).
 *   The provenance subquery is pinned to `orgId`.
 * - Annual path: year-keyed teams for the scope's year that no event has claimed.
 *
 * Callers still add `eq(adminTeams.orgId, orgId)` themselves; this predicate only narrows by scope.
 * Raw SQL with a fixed `lcy` alias keeps the subquery's columns out of the relational-query
 * aliasing, which rewrites every Drizzle column to the root table.
 */
export function teamScopeCondition(orgId: string, scope: RenderableEventScope): SQL {
  if (scope.kind === "annual") {
    return sql`(${adminTeams.eventId} is null and ${adminTeams.year} = ${scope.year})`;
  }
  const eventId = scope.event.id;
  const legacyYearMatches = sql`exists (
    select 1 from ${legacyCampYearDetails} lcy
    where lcy.org_id = ${orgId} and lcy.event_id = ${eventId} and lcy.source_year = ${adminTeams.year}
  )`;
  return sql`(${adminTeams.eventId} = ${eventId} or (${adminTeams.eventId} is null and ${legacyYearMatches}))`;
}
