import { formatInTimeZone } from "date-fns-tz";

export interface ImportantDate {
  id: string;
  title: string;
  description: string | null;
  date: string;
  endDate: string | null;
  category: string | null;
}

/** De-facto camp timezone until org-wide tz is stored. */
export const DEFAULT_CAMP_TZ = "America/Los_Angeles";

export const categoryColors: Record<string, string> = {
  dues: "badge-primary",
  documents: "badge-secondary",
  tickets: "badge-error",
  event: "badge-outline",
  system: "badge-warning",
  other: "badge-ghost",
};

/**
 * Split dates into active / upcoming / past by lexical comparison of the stored
 * `YYYY-MM-DD` strings against `today`. A multi-day date is active while today
 * falls within `[date, endDate]`. Lexical compare is correct for zero-padded
 * ISO dates and avoids any UTC-midnight drift.
 */
export function bucketDates(dates: ImportantDate[], today: string) {
  const active: ImportantDate[] = [];
  const upcoming: ImportantDate[] = [];
  const past: ImportantDate[] = [];

  for (const d of dates) {
    const start = d.date;
    const end = d.endDate ?? d.date;

    if (start <= today && end >= today) {
      active.push(d);
    } else if (start > today) {
      upcoming.push(d);
    } else {
      past.push(d);
    }
  }

  return { active, upcoming, past };
}

/**
 * Resolve a candidate IANA timezone, falling back when it's missing or invalid.
 * `camp_settings.timezone` is a free-form k/v value, so an empty or bogus string
 * would otherwise make `date-fns-tz` throw a RangeError and break the page.
 */
export function resolveTimeZone(candidate: string | undefined | null, fallback: string): string {
  if (!candidate) return fallback;
  try {
    // Throws RangeError for an invalid zone; succeeds (and is cheap) otherwise.
    new Intl.DateTimeFormat("en-US", { timeZone: candidate });
    return candidate;
  } catch {
    return fallback;
  }
}

/**
 * Current calendar date (`YYYY-MM-DD`) in the camp timezone. Deriving "today"
 * from the camp tz — not the server clock (which runs in UTC) — keeps the
 * past/upcoming split correct around midnight.
 */
export function currentDateInTz(timeZone: string, now: Date = new Date()): string {
  return formatInTimeZone(now, timeZone, "yyyy-MM-dd");
}

/**
 * Render a stored `YYYY-MM-DD` date (or range) for display. A stored date is a
 * calendar day with no associated time/zone, so it's rendered verbatim (anchored
 * and formatted in UTC) — it must show the same day to every viewer regardless
 * of timezone. (Timezone matters only for "today"; see `currentDateInTz`.)
 */
/**
 * Summarize not-past important dates for hub tiles: count and the earliest title
 * still active or upcoming relative to camp-tz `today`. Preserves `dates` sort order.
 */
export function summarizeNotPastImportantDates(
  dates: Pick<ImportantDate, "title" | "date" | "endDate">[],
  today: string,
): { count: number; nextTitle: string | null } {
  const notPast = dates.filter((d) => {
    const end = d.endDate ?? d.date;
    return end >= today;
  });
  return { count: notPast.length, nextTitle: notPast[0]?.title ?? null };
}

export function formatDateRange(date: string, endDate: string | null): string {
  const fmt = (d: string) => formatInTimeZone(new Date(`${d}T00:00:00Z`), "UTC", "EEE, MMM d");
  return endDate ? `${fmt(date)} – ${fmt(endDate)}` : fmt(date);
}
