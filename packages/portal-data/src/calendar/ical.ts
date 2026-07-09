/**
 * Minimal iCalendar (.ics) generator. Produces RFC 5545 compliant VCALENDAR with
 * VEVENT components, supporting both timed events (shift assignments) and all-day
 * events (important dates, single- or multi-day).
 *
 * Uses stable UIDs so republishing updates (not duplicates) existing events.
 */

export interface CalendarEvent {
  /** Stable identifier — used as iCal UID to allow updates on republish */
  uid: string;
  summary: string;
  /** ISO date string (YYYY-MM-DD) — start date */
  date: string;
  /**
   * Start/end time (HH:MM or HH:MM:SS). Provide BOTH for a timed event or NEITHER for
   * an all-day event (DTSTART;VALUE=DATE, no timezone). Supplying only one is treated
   * as all-day — the lone time is ignored.
   */
  startTime?: string;
  endTime?: string;
  /**
   * ISO date string (YYYY-MM-DD) — inclusive end date for a multi-day all-day
   * event. Only used when the event is all-day (no startTime/endTime).
   */
  endDate?: string;
  description?: string;
  location?: string;
}

export interface GenerateICSOptions {
  /** X-WR-CALNAME shown as the calendar's display name in clients. */
  calendarName?: string;
  /** PRODID identifying the product that generated the feed. */
  prodId?: string;
}

/** Burning Man timezone (America/Los_Angeles for Black Rock City) */
const TIMEZONE = "America/Los_Angeles";
const DEFAULT_CALENDAR_NAME = "Camp Shifts";
const DEFAULT_PROD_ID = "-//Camp//Shift Assignments//EN";

/**
 * Convert a date + time into iCal datetime format (no timezone offset — paired
 * with a TZID parameter). Input: date="2026-08-25", time="09:00" → "20260825T090000".
 */
function toICalDateTime(date: string, time: string): string {
  const d = date.replace(/-/g, "");
  const t = time.replace(/:/g, "").padEnd(6, "0");
  return `${d}T${t}`;
}

/** Convert an ISO date (YYYY-MM-DD) to the iCal date form YYYYMMDD. */
function toICalDate(date: string): string {
  return date.replace(/-/g, "");
}

/**
 * Add `days` to an ISO date and return the iCal date form (YYYYMMDD). Uses UTC so
 * the result is independent of the server timezone. All-day DTEND is exclusive per
 * RFC 5545, so the end date is the day AFTER the last day.
 */
function shiftICalDate(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  const yyyy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yyyy}${mm}${dd}`;
}

/**
 * Escape special characters per RFC 5545. All line breaks (CRLF, CR, LF) collapse
 * to a literal `\n` so user-supplied text (e.g. a date title) can't inject a raw
 * line break that a lenient parser might read as a new property/component.
 */
function escapeText(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

const utf8 = new TextEncoder();

/**
 * Fold a content line to 75 octets per RFC 5545 §3.1: continuation lines are
 * prefixed with a single space. Splits on UTF-8 octet boundaries (never mid
 * multibyte character) so accented/emoji titles stay intact.
 */
function foldLine(line: string): string {
  if (utf8.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let currentBytes = 0;
  let first = true;
  for (const ch of line) {
    const chBytes = utf8.encode(ch).length;
    // Continuation lines reserve one octet for the leading space.
    const limit = first ? 75 : 74;
    if (currentBytes + chBytes > limit) {
      parts.push(first ? current : ` ${current}`);
      first = false;
      current = ch;
      currentBytes = chBytes;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  parts.push(first ? current : ` ${current}`);
  return parts.join("\r\n");
}

/** Generate a DTSTAMP (current UTC time) */
function dtstamp(): string {
  return new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
}

/**
 * Generate a complete .ics calendar string containing the given events. All events
 * share a single VCALENDAR wrapper. Events with start/end times are timed (TZID);
 * events without are all-day (VALUE=DATE, with an exclusive DTEND).
 */
export function generateICS(events: CalendarEvent[], options: GenerateICSOptions = {}): string {
  const calendarName = options.calendarName ?? DEFAULT_CALENDAR_NAME;
  const prodId = options.prodId ?? DEFAULT_PROD_ID;

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:${prodId}`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(calendarName)}`,
    `X-WR-TIMEZONE:${TIMEZONE}`,
  ];

  const stamp = dtstamp();

  for (const event of events) {
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${event.uid}`);
    lines.push(`DTSTAMP:${stamp}`);
    if (event.startTime && event.endTime) {
      lines.push(`DTSTART;TZID=${TIMEZONE}:${toICalDateTime(event.date, event.startTime)}`);
      lines.push(`DTEND;TZID=${TIMEZONE}:${toICalDateTime(event.date, event.endTime)}`);
    } else {
      // All-day: DTEND is exclusive — single-day → date+1, multi-day → (endDate inclusive)+1.
      lines.push(`DTSTART;VALUE=DATE:${toICalDate(event.date)}`);
      lines.push(`DTEND;VALUE=DATE:${shiftICalDate(event.endDate ?? event.date, 1)}`);
    }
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

  return lines.map(foldLine).join("\r\n");
}
