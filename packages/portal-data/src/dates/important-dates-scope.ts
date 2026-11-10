import { importantDates, legacyCampYearDetails } from "@playa-os/db/schema";
import { type SQL, sql } from "drizzle-orm";

import type { ResolvedReadScope } from "../org/resolved-read-scope";

/**
 * The important dates a resolved scope owns (ADR-132). Shared by the portal pages, the member
 * dashboard and the API, so one event never reads another event's dates or the annual path's.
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
export function importantDatesScopeCondition(orgId: string, scope: ResolvedReadScope): SQL {
  if (scope.kind === "annual") {
    return sql`(${importantDates.eventId} is null and ${importantDates.year} = ${scope.year})`;
  }
  const legacyYearMatches = sql`exists (
    select 1 from ${legacyCampYearDetails} lcy
    where lcy.org_id = ${orgId} and lcy.event_id = ${scope.eventId} and lcy.source_year = ${importantDates.year}
  )`;
  return sql`(${importantDates.eventId} = ${scope.eventId} or (${importantDates.eventId} is null and ${legacyYearMatches}))`;
}
