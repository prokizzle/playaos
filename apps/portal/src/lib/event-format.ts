import type { BadgeTone } from "@playaos/ui-kit";

/** Event dates are calendar dates (YYYY-MM-DD); format them as dates, never shifted by a zone. */
function formatCalendarDate(date: string): string {
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

export function formatEventDates(startDate: string | null, endDate: string | null): string {
  if (!startDate && !endDate) return "Dates not set";
  if (!startDate || !endDate || startDate === endDate) return formatCalendarDate(startDate ?? endDate ?? "");
  return `${formatCalendarDate(startDate)} – ${formatCalendarDate(endDate)}`;
}

/** A timestamp in the event's own time zone, falling back to UTC when the zone is unset or unknown. */
export function formatEventTimestamp(value: string, timezone: string | null): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown time";
  // dateStyle/timeStyle cannot be combined with timeZoneName (Intl throws), so spell the fields out.
  const options: Intl.DateTimeFormatOptions = {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  };
  try {
    return new Intl.DateTimeFormat("en-US", { ...options, timeZone: timezone ?? "UTC" }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }).format(date);
  }
}

export const PARTICIPATION_STATUS_LABELS: Record<string, { label: string; tone: BadgeTone }> = {
  pending: { label: "Awaiting organizer approval", tone: "warning" },
  confirmed: { label: "Registered", tone: "success" },
  waitlisted: { label: "On the waitlist", tone: "info" },
  declined: { label: "Declined by organizers", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  legacy_unknown: { label: "Imported registration", tone: "neutral" },
};
