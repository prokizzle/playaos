/**
 * Minimal iCalendar (.ics) generator for shift assignment calendar events.
 * Produces RFC 5545 compliant VCALENDAR with VEVENT components.
 *
 * Uses stable UIDs based on shift ID so republishing updates (not duplicates)
 * existing calendar events.
 */

export interface CalendarEvent {
  /** Stable identifier — used as iCal UID to allow updates on republish */
  uid: string;
  summary: string;
  /** ISO date string (YYYY-MM-DD) */
  date: string;
  /** Time string (HH:MM or HH:MM:SS) */
  startTime: string;
  /** Time string (HH:MM or HH:MM:SS) */
  endTime: string;
  description?: string;
  location?: string;
}

/** Burning Man timezone (America/Los_Angeles for Black Rock City) */
const TIMEZONE = "America/Los_Angeles";
const CALENDAR_NAME = "Waffles Camp Shifts";

/**
 * Convert a date + time into iCal DTSTART/DTEND format with timezone.
 * Input: date="2026-08-25", time="09:00"
 * Output: "20260825T090000"
 */
function toICalDateTime(date: string, time: string): string {
  const d = date.replace(/-/g, "");
  const t = time.replace(/:/g, "").padEnd(6, "0");
  return `${d}T${t}`;
}

/** Escape special characters per RFC 5545 */
function escapeText(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
}

/** Generate a DTSTAMP (current UTC time) */
function dtstamp(): string {
  return new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
}

/**
 * Generate a complete .ics calendar string containing the given events.
 * All events share a single VCALENDAR wrapper.
 */
export function generateICS(events: CalendarEvent[]): string {
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Waffles Camp//Shift Assignments//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${CALENDAR_NAME}`,
    `X-WR-TIMEZONE:${TIMEZONE}`,
  ];

  const stamp = dtstamp();

  for (const event of events) {
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${event.uid}`);
    lines.push(`DTSTAMP:${stamp}`);
    lines.push(`DTSTART;TZID=${TIMEZONE}:${toICalDateTime(event.date, event.startTime)}`);
    lines.push(`DTEND;TZID=${TIMEZONE}:${toICalDateTime(event.date, event.endTime)}`);
    lines.push(`SUMMARY:${escapeText(event.summary)}`);
    if (event.description) {
      lines.push(`DESCRIPTION:${escapeText(event.description)}`);
    }
    if (event.location) {
      lines.push(`LOCATION:${escapeText(event.location)}`);
    }
    // SEQUENCE increments on updates — use 0 for initial publish
    lines.push("SEQUENCE:0");
    lines.push("STATUS:CONFIRMED");
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");

  return lines.join("\r\n");
}
