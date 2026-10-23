import { formatInTimeZone, fromZonedTime } from "date-fns-tz";

/**
 * Camp's operating timezone. Meeting times are entered + displayed as Pacific
 * wall-clock so everyone (admins and members, wherever they are) sees the same
 * time. Stored values remain UTC instants (timestamptz).
 */
export const CAMP_TIME_ZONE = "America/Los_Angeles";

/**
 * Convert a naive `datetime-local` string ("YYYY-MM-DDTHH:mm"), entered as camp
 * (Pacific) wall-clock time, into a UTC ISO instant for storage. DST-correct.
 */
export function pacificDateTimeToUtcIso(naiveLocal: string): string {
  return fromZonedTime(naiveLocal, CAMP_TIME_ZONE).toISOString();
}

/**
 * Format a stored instant as a camp-time range, e.g.
 * "Sun, Aug 2, 11:00 AM – 12:30 PM PT" (or no end time → "… 11:00 AM PT").
 */
export function formatMeetingRange(startsAt: string | Date, endsAt?: string | Date | null): string {
  const start = formatInTimeZone(startsAt, CAMP_TIME_ZONE, "EEE, MMM d, h:mm a");
  if (!endsAt) return `${start} PT`;
  const end = formatInTimeZone(endsAt, CAMP_TIME_ZONE, "h:mm a");
  return `${start} – ${end} PT`;
}

/** Format just the date+time of an instant in camp time, e.g. "Sun, Aug 2, 11:00 AM PT". */
export function formatMeetingDateTime(value: string | Date): string {
  return `${formatInTimeZone(value, CAMP_TIME_ZONE, "EEE, MMM d, h:mm a")} PT`;
}

/** Short camp-time date only, e.g. "Aug 2" (pinned to Pacific so it can't shift a day). */
export function formatMeetingDateShort(value: string | Date): string {
  return formatInTimeZone(value, CAMP_TIME_ZONE, "MMM d");
}
