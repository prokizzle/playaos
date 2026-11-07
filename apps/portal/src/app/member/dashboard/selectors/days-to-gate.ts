/**
 * Whole calendar days from today, in the event's time zone, to the gate date (the rendered
 * event's start date, a `YYYY-MM-DD` calendar date). Null if there is no date, or on and after
 * the start day.
 *
 * Both dates are compared as calendar days: parsing `YYYY-MM-DD` with `new Date()` would mean
 * midnight UTC, which drops the countdown a day early west of UTC.
 */
const MS_PER_DAY = 1000 * 60 * 60 * 24;
const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function calendarDayNumber(date: string): number | null {
  const match = CALENDAR_DATE.exec(date);
  if (!match) return null;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / MS_PER_DAY;
}

/** `now` as a `YYYY-MM-DD` calendar date in `timeZone`. */
function todayIn(timeZone: string, now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function daysToGate(startDate: string | null | undefined, now: Date, timeZone: string): number | null {
  if (!startDate) return null;
  const start = calendarDayNumber(startDate);
  const today = calendarDayNumber(todayIn(timeZone, now));
  if (start === null || today === null) return null;
  const days = start - today;
  return days > 0 ? days : null;
}
