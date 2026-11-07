import type { DbSchema } from "@playa-os/db/client";
import { eventPhases, events, organizations } from "@playa-os/db/schema";
import { and, eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

type SelectDb = Pick<PostgresJsDatabase<DbSchema>, "select" | "execute">;

/** Inclusive local-date range an event's shifts may fall in. */
export interface EventShiftWindow {
  startDate: string;
  endDate: string;
}

/**
 * The operational envelope of an event (ADR-128): its main dates widened by any explicit phases
 * (setup, teardown). With no phases it is the main dates. Null when the event has no dates yet
 * (a draft or an imported archived record), in which case no bound applies.
 *
 * Pass the shift write's transaction: the event row is locked FOR SHARE first, so an event edit
 * (which locks it FOR UPDATE) cannot move the dates until the shift write commits. The org row is
 * taken FOR KEY SHARE before it: the shift insert reaches the org through its foreign key, and an
 * organizer confirmation locks the org before the event, so taking the org lock after the event
 * could deadlock. Event writers take no participation or shift locks after that, so this adds no
 * cycle (lock order: see `lockShiftForSignup`). Phases have no runtime writer; they are covered by the same row lock
 * only by convention.
 */
export async function loadEventShiftWindow(
  db: SelectDb,
  orgId: string,
  eventId: string,
): Promise<EventShiftWindow | null> {
  await db.execute(sql`select 1 from ${organizations} where ${organizations.id} = ${orgId} for key share`);
  await db.execute(
    sql`select 1 from ${events} where ${events.orgId} = ${orgId} and ${events.id} = ${eventId} for share`,
  );
  const [row] = await db
    .select({
      startDate: sql<string | null>`least(${events.startDate}, min(${eventPhases.startDate}))::text`,
      endDate: sql<string | null>`greatest(${events.endDate}, max(${eventPhases.endDate}))::text`,
    })
    .from(events)
    .leftJoin(eventPhases, and(eq(eventPhases.orgId, events.orgId), eq(eventPhases.eventId, events.id)))
    .where(and(eq(events.orgId, orgId), eq(events.id, eventId)))
    .groupBy(events.id, events.startDate, events.endDate);
  if (!row?.startDate || !row.endDate) return null;
  return { startDate: row.startDate, endDate: row.endDate };
}

/** The first date outside the window, or undefined when every date fits (or there is no window). */
export function firstDateOutsideEventWindow(dates: string[], window: EventShiftWindow | null): string | undefined {
  if (!window) return undefined;
  return dates.find((date) => date < window.startDate || date > window.endDate);
}

/** Message for a shift date outside its event's window. */
export function eventWindowMessage(date: string, window: EventShiftWindow): string {
  return `Shift date ${date} is outside this event's dates (${window.startDate} to ${window.endDate})`;
}
