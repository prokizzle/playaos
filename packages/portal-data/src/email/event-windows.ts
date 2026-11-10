/**
 * Event selection for scheduled email jobs (playa-0i3qp.11.4.4, ADR-128).
 *
 * Jobs fan out over every published event explicitly. Nothing here picks an "active year", a
 * default event, or a server-clock year: an event is in scope only through its own lifecycle
 * status and its own local dates.
 */

import { dbAdmin } from "@playa-os/db/client";
import { eventPhases, events, organizations } from "@playa-os/db/schema";
import { formatInTimeZone } from "date-fns-tz";
import { and, eq, sql } from "drizzle-orm";

/** Fallback only for an invalid stored zone; published events always carry a timezone. */
export const DEFAULT_CAMP_TZ = "America/Los_Angeles";

export interface EventWindow {
  orgId: string;
  slug: string;
  eventId: string;
  eventName: string;
  timezone: string;
  /** Inclusive local start of the operating envelope (main dates plus explicit phases). */
  windowStart: string;
  /** Inclusive local end of the operating envelope (main dates plus explicit phases). */
  windowEnd: string;
}

export function resolveTimeZone(candidate: string | undefined | null, fallback: string = DEFAULT_CAMP_TZ): string {
  if (!candidate) return fallback;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate });
    return candidate;
  } catch {
    return fallback;
  }
}

/** Local calendar date YYYY-MM-DD in the given zone. */
export function campLocalDate(timeZone: string, now: Date = new Date()): string {
  return formatInTimeZone(now, timeZone, "yyyy-MM-dd");
}

/** The event's own local calendar date at `now`. */
export function eventLocalDate(event: Pick<EventWindow, "timezone">, now: Date = new Date()): string {
  return campLocalDate(resolveTimeZone(event.timezone), now);
}

/**
 * Open for member reminders: published and its operating envelope has not ended in the event's
 * own timezone. Upcoming events are open; a finished event stops nagging the day after it ends.
 */
export function isEventOpenForReminders(event: EventWindow, now: Date = new Date()): boolean {
  return eventLocalDate(event, now) <= event.windowEnd;
}

/** True when the event's operating envelope includes the given local date. */
export function eventCoversDate(event: EventWindow, localDate: string): boolean {
  return event.windowStart <= localDate && localDate <= event.windowEnd;
}

// An event with no phases has NULL phase aggregates; COALESCE each aggregate to the event's own
// dates so least/greatest never sees NULL from the left join. A missing end date is a one-day event.
// Built per call rather than at module load, so importing this module touches no schema column
// (a test that mocks `@playa-os/db/schema` without `events` can still import it).
const envelopeStart = () =>
  sql<string | null>`least(${events.startDate}, coalesce(min(${eventPhases.startDate}), ${events.startDate}))::text`;
const envelopeEnd = () =>
  sql<
    string | null
  >`greatest(coalesce(${events.endDate}, ${events.startDate}), coalesce(max(${eventPhases.endDate}), ${events.endDate}, ${events.startDate}))::text`;

/**
 * One org event's operating envelope (main dates plus explicit phases), the window the scheduled
 * kitchen briefing covers. Null for an event with no dates yet. Any status: an admin previews a
 * draft's days too (playa-0i3qp.11.17).
 */
export async function readEventWindow(
  orgId: string,
  eventId: string,
): Promise<{ windowStart: string; windowEnd: string } | null> {
  const [row] = await dbAdmin
    .select({ windowStart: envelopeStart(), windowEnd: envelopeEnd() })
    .from(events)
    .leftJoin(eventPhases, and(eq(eventPhases.orgId, events.orgId), eq(eventPhases.eventId, events.id)))
    .where(and(eq(events.orgId, orgId), eq(events.id, eventId)))
    .groupBy(events.orgId, events.id);
  return row?.windowStart && row.windowEnd ? { windowStart: row.windowStart, windowEnd: row.windowEnd } : null;
}

/**
 * Every published event across all orgs, with its operating envelope. Privileged system-job read:
 * the org slug is joined on the event's own org, and phases are joined on (org, event).
 */
export async function listPublishedEventWindows(): Promise<EventWindow[]> {
  const rows = await dbAdmin
    .select({
      orgId: events.orgId,
      slug: organizations.slug,
      eventId: events.id,
      eventName: events.name,
      timezone: events.timezone,
      windowStart: envelopeStart(),
      windowEnd: envelopeEnd(),
    })
    .from(events)
    .innerJoin(organizations, eq(organizations.id, events.orgId))
    .leftJoin(eventPhases, and(eq(eventPhases.orgId, events.orgId), eq(eventPhases.eventId, events.id)))
    .where(eq(events.status, "published"))
    .groupBy(events.orgId, events.id, organizations.id)
    .orderBy(events.orgId, events.startDate, events.id);

  // events_published_metadata_check guarantees dates + timezone; skip defensively rather than guess.
  return rows.flatMap((row) =>
    row.timezone && row.windowStart && row.windowEnd
      ? [
          {
            orgId: row.orgId,
            slug: row.slug,
            eventId: row.eventId,
            eventName: row.eventName,
            timezone: row.timezone,
            windowStart: row.windowStart,
            windowEnd: row.windowEnd,
          },
        ]
      : [],
  );
}

/**
 * Set the portal event-context query param so the member lands in this event. Replaces any existing
 * `eventId` and keeps other params and the fragment intact. `url` must be absolute.
 */
export function withEventContext(url: string, eventId: string): string {
  const parsed = new URL(url);
  parsed.searchParams.set("eventId", eventId);
  return parsed.toString();
}
