import { and, eq, isNull, or, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

/**
 * Rows an event view reads (ADR-132): the event's own rows plus, when `year` is known, that year's
 * unscoped (`event_id IS NULL`) rows. Unscoped rows are annual or shared camp records (legacy rows,
 * system dates, shared documents) that no backfill attributed to an event, so a year with one
 * event keeps its annual result. Rows of another event never match, so same-year events stay apart.
 */
export function eventOrSharedYearRows(
  table: { eventId: AnyPgColumn; year: AnyPgColumn },
  eventId: string,
  year: number | undefined,
): SQL {
  if (year === undefined) return eq(table.eventId, eventId);
  return or(eq(table.eventId, eventId), and(isNull(table.eventId), eq(table.year, year))) as SQL;
}
