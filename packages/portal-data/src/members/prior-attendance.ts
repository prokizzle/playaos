import { events } from "@playa-os/db/schema";
import { lt, type SQL, sql } from "drizzle-orm";

/**
 * True when an event ended before `startDate`. `events.end_date` is optional, so an undated
 * end falls back to the event's start; otherwise a past single-day event never counts as prior
 * attendance and a returning member is treated as a first-timer.
 */
export function eventEndedBefore(startDate: string): SQL {
  return lt(sql`coalesce(${events.endDate}, ${events.startDate})`, startDate);
}
