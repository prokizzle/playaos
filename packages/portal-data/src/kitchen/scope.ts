import { and, type Column, eq, isNull, type SQL } from "drizzle-orm";

/**
 * The scope a kitchen or shopping write (or read) covers (ADR-132): one event, or on the annual path
 * the year with no event. Portal pages pass their rendered scope as `{ year, eventId }`.
 */
export interface EventRowScope {
  year: number;
  /** null on the annual path: the year has no event. */
  eventId: string | null;
}

/** A table that carries both scope columns: menu items, daily notes, shopping items, important dates. */
export interface EventRowScopedTable {
  eventId: Column;
  year: Column;
}

/**
 * The rows a scope owns: an event's rows, or on the annual path the year's event-less rows. Event
 * rows never leak into the annual view, nor another event's rows into this one. Callers still add the
 * table's `orgId` condition.
 */
export function eventRowScope(table: EventRowScopedTable, scope: EventRowScope): SQL {
  return scope.eventId
    ? eq(table.eventId, scope.eventId)
    : (and(isNull(table.eventId), eq(table.year, scope.year)) as SQL);
}
