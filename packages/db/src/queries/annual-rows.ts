import { and, type Column, eq, isNull, notInArray, or, type SQL } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";

import { events } from "../schema/events";

/** A table stored under a camp year that may also belong to an event. */
export interface AnnualScopedTable {
  year: Column;
  eventId: Column;
}

/**
 * The annual rows of a year: `year = Y AND event_id IS NULL` (playa-0i3qp.11.100). An annual read
 * must never return an event's rows just because they carry the same year: a year can resolve to
 * annual for a caller who cannot see its event (a hidden draft), and event rows may carry a year.
 */
export function annualRows(table: AnnualScopedTable, year: number): SQL {
  return and(eq(table.year, year), isNull(table.eventId)) as SQL;
}

/**
 * A reader's year/event filter (playa-0i3qp.11.100): an `eventId` reads that event's rows only,
 * whatever their year (event rows may have no year); a `year` alone reads the year's annual rows;
 * neither adds no condition. Callers resolve the request scope first, never the clock.
 */
export function yearOrEventRows(
  table: AnnualScopedTable,
  filters: { year?: number; eventId?: string },
): SQL | undefined {
  if (filters.eventId !== undefined) return eq(table.eventId, filters.eventId);
  if (filters.year !== undefined) return annualRows(table, filters.year);
  return undefined;
}

/**
 * Rows that do not belong to a draft event: annual rows plus rows of published or archived events
 * (ADR-128, playa-0i3qp.11.127). A list read with no year or eventId returns every year, so for a
 * caller who cannot see drafts the query itself leaves draft rows out, before limit and offset.
 *
 * The draft ids come from a subquery builder, not raw SQL: a relational `findMany` re-aliases every
 * column in its `where` to the root table, which would turn `events.id` into the root table's id.
 */
export function excludeDraftEventRows(table: { eventId: Column }, orgId: string): SQL {
  // Scoped to the caller's org like the outer query, so the subquery reads only this tenant's events.
  const draftEventIds = new QueryBuilder()
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.orgId, orgId), eq(events.status, "draft")));
  return or(isNull(table.eventId), notInArray(table.eventId, draftEventIds)) as SQL;
}
