/**
 * Generate iCal (.ics) content for interview events.
 * Uses raw string generation — no library needed for simple VEVENTs.
 */

export interface ICalEventOptions {
  uid: string;
  summary: string;
  description: string;
  startUtc: Date;
  endUtc: Date;
  location?: string;
}

function formatICalDate(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

/** Generate a single-event .ics file content */
export function generateICalEvent(options: ICalEventOptions): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Waffles & House//Interview Calendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${options.uid}@wafflecamp.com`,
    `DTSTART:${formatICalDate(options.startUtc)}`,
    `DTEND:${formatICalDate(options.endUtc)}`,
    `SUMMARY:${escapeICalText(options.summary)}`,
    `DESCRIPTION:${escapeICalText(options.description)}`,
    ...(options.location ? [`LOCATION:${escapeICalText(options.location)}`] : []),
    `DTSTAMP:${formatICalDate(new Date())}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return foldICalLines(lines.join("\r\n"));
}

/** Generate a Google Calendar event creation URL */
export function generateGoogleCalendarUrl(options: {
  title: string;
  startUtc: Date;
  endUtc: Date;
  description: string;
}): string {
  const formatGoogleDate = (d: Date) =>
    d
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}/, "");
  const dates = `${formatGoogleDate(options.startUtc)}/${formatGoogleDate(options.endUtc)}`;

  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: options.title,
    dates,
    details: options.description,
  });

  return `https://calendar.google.com/calendar/r/eventedit?${params.toString()}`;
}

/** Escape special characters for iCal text fields */
function escapeICalText(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
}

/** Generate a multi-event iCal feed (VCALENDAR with multiple VEVENTs) */
export function generateICalFeed(events: ICalEventOptions[]): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Waffles & House//Interview Calendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:W&H Interviews",
  ];

  for (const event of events) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${event.uid}@wafflecamp.com`,
      `DTSTART:${formatICalDate(event.startUtc)}`,
      `DTEND:${formatICalDate(event.endUtc)}`,
      `SUMMARY:${escapeICalText(event.summary)}`,
      `DESCRIPTION:${escapeICalText(event.description)}`,
      ...(event.location ? [`LOCATION:${escapeICalText(event.location)}`] : []),
      `DTSTAMP:${formatICalDate(new Date())}`,
      "END:VEVENT",
    );
  }

  lines.push("END:VCALENDAR");
  return foldICalLines(lines.join("\r\n"));
}

/**
 * Fold iCal content lines per RFC 5545 (max 75 octets per line).
 * Continuation lines start with a space.
 */
function foldICalLines(content: string): string {
  return content
    .split("\r\n")
    .map((line) => {
      if (line.length <= 75) return line;
      const parts: string[] = [];
      parts.push(line.slice(0, 75));
      let i = 75;
      while (i < line.length) {
        parts.push(` ${line.slice(i, i + 74)}`);
        i += 74;
      }
      return parts.join("\r\n");
    })
    .join("\r\n");
}
