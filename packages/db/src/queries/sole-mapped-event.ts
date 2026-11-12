import { type SQL, type SQLWrapper, sql } from "drizzle-orm";

/**
 * True when `eventId` is the only event `legacy_camp_year_details` maps to `year` (ADR-128
 * provenance, ADR-132 main event). The table is keyed by (org_id, event_id), not by source year,
 * so two events can map to one year; then neither is the main event and neither reads the year's
 * annual rows. This is the SQL form of `mainEventYear` in portal-data `participation/write.ts`
 * (`findMainEvents` returning exactly `[eventId]`), for synchronous scope builders and joins.
 *
 * `year` is a number or a column of the outer row. The subqueries use raw table names and fixed
 * aliases (`lcy`, `lcy_other`): a relational `findMany` re-aliases every drizzle column in its
 * WHERE to the root table, which would point provenance columns at the outer table.
 */
export function soleMappedEventSql(orgId: string, eventId: string, year: number | SQLWrapper): SQL {
  return sql`exists (
    select 1 from legacy_camp_year_details lcy
    where lcy.org_id = ${orgId} and lcy.event_id = ${eventId} and lcy.source_year = ${year}
      and not exists (
        select 1 from legacy_camp_year_details lcy_other
        where lcy_other.org_id = lcy.org_id and lcy_other.source_year = lcy.source_year
          and lcy_other.event_id <> lcy.event_id
      )
  )`;
}

/**
 * Rows of a year-and-event table an event reads (ADR-132): rows stamped with the event, plus legacy
 * year-keyed rows (no `event_id`) whose year this event is the sole camp-year mapping of. A second
 * event of the same year, mapped or not, never reads them. Callers still filter `orgId` on the row.
 */
export function eventOrSoleMappedYearRows(
  table: { eventId: SQLWrapper; year: SQLWrapper },
  orgId: string,
  eventId: string,
): SQL {
  return sql`(${table.eventId} = ${eventId} or (${table.eventId} is null and ${soleMappedEventSql(orgId, eventId, table.year)}))`;
}
