import { type SQL, sql } from "drizzle-orm";

import { importantDates, legacyCampYearDetails } from "../schema/schema";

/**
 * Which important dates a surface reads (ADR-132): one event's, or an annual year's. An event scope
 * may carry its resolved year (the portal's `ResolvedReadScope`); the rule ignores it, because an
 * event's legacy dates follow its camp-year provenance, not a calendar year.
 */
export type ImportantDatesScope = { kind: "event"; eventId: string; year?: number } | { kind: "annual"; year: number };

/**
 * The one important-dates scope rule (playa-0i3qp.11.19), used by the portal pages, the member
 * dashboard, `GET /api/v1/admin/important-dates` and `GET /api/v1/important-dates`, so one event
 * never reads another event's dates or the annual path's.
 *
 * - Event path: dates stamped with the event, plus legacy year-keyed dates (no `event_id`) whose
 *   year is this event's camp-year provenance — the same rule as the gate bulk read (ADR-128).
 *   The provenance subquery is pinned to `orgId`.
 * - Annual path: year-keyed dates for the scope's year that no event has claimed.
 *
 * Callers still add `eq(importantDates.orgId, orgId)` themselves; this predicate only narrows by scope.
 * Raw SQL with a fixed `lcy` alias keeps the subquery's columns out of the relational-query
 * aliasing, which rewrites every Drizzle column to the root table.
 */
export function importantDatesScopeCondition(orgId: string, scope: ImportantDatesScope): SQL {
  if (scope.kind === "annual") {
    return sql`(${importantDates.eventId} is null and ${importantDates.year} = ${scope.year})`;
  }
  const legacyYearMatches = sql`exists (
    select 1 from ${legacyCampYearDetails} lcy
    where lcy.org_id = ${orgId} and lcy.event_id = ${scope.eventId} and lcy.source_year = ${importantDates.year}
  )`;
  return sql`(${importantDates.eventId} = ${scope.eventId} or (${importantDates.eventId} is null and ${legacyYearMatches}))`;
}
