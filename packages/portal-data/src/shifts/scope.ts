import { shifts } from "@playa-os/db/schema";
import { and, eq, isNull, type SQL } from "drizzle-orm";

/**
 * A resolved shift read/write scope (ADR-132).
 *
 * `eventId` set: the event path, keyed on `shifts.event_id`. `year` is the event's
 * year and is kept for date checks and travel-date lookups, not for filtering.
 * `eventId` absent: the annual path for `year`.
 */
export interface ShiftScope {
  year: number;
  eventId?: string;
}

/**
 * Which shifts a scope covers.
 *
 * Event path: that event's shifts only. Annual path: that year's untagged shifts
 * (`event_id IS NULL`), never event-owned ones, so two same-year events and the
 * annual calendar never mix. Mirrors `definitionScope` in `../dues/definition-scope`.
 */
export function shiftScopeWhere(scope: ShiftScope): SQL {
  if (scope.eventId) return eq(shifts.eventId, scope.eventId);
  return and(eq(shifts.year, scope.year), isNull(shifts.eventId)) as SQL;
}
