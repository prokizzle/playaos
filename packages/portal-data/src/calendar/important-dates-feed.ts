import { type CalendarEvent, generateICS } from "./ical";

/** The subset of an important_dates row needed to build a calendar feed entry. */
export interface ImportantDateForFeed {
  id: string;
  title: string;
  description: string | null;
  /** ISO start date (YYYY-MM-DD). */
  date: string;
  /** Inclusive ISO end date for a multi-day range, or null for a single day. */
  endDate: string | null;
}

/**
 * Build a subscribable .ics feed of a camp's important dates. Each date is an
 * all-day event with a stable UID (derived from the row id) so re-fetching the
 * feed updates existing events instead of duplicating them.
 */
export function buildImportantDatesFeed(dates: ImportantDateForFeed[], campName: string): string {
  const events: CalendarEvent[] = dates.map((d) => ({
    uid: `important-date-${d.id}@playaos.app`,
    summary: d.title,
    date: d.date,
    endDate: d.endDate ?? undefined,
    description: d.description ?? undefined,
  }));
  return generateICS(events, {
    calendarName: `${campName} Important Dates`,
    prodId: "-//PlayaOS//Important Dates//EN",
  });
}
