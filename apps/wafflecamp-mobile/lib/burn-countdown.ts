/** Minimum shape this module needs from an important_dates row. Defined
 * locally so this utility does not depend on the React Query hook layer. */
export interface BurnCountdownDate {
  title: string;
  date: string;
}

const BURN_WEEK_TITLE_PATTERN = /burn\s*week/i;

/** Local noon for "today" — matches the noon-anchored target dates so day deltas are stable
 * across DST transitions and avoids an off-by-one from a midnight↔noon mismatch. */
function noonToday(): Date {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  return d;
}

function parseLocalNoon(isoDate: string): Date {
  return new Date(`${isoDate}T12:00:00`);
}

/** Use only configured upcoming Burn Week dates. */
export function burnTarget(importantDates: BurnCountdownDate[] | undefined): Date | undefined {
  const today = noonToday();
  return (importantDates ?? [])
    .filter((row) => BURN_WEEK_TITLE_PATTERN.test(row.title))
    .map((row) => parseLocalNoon(row.date))
    .filter((dt) => dt >= today)
    .sort((a, b) => a.getTime() - b.getTime())[0];
}

export function nextBurnCountdown(importantDates: BurnCountdownDate[] | undefined): {
  days: number | null;
  monthDay: string | null;
  nextEvent: string | null;
} {
  const today = noonToday();
  const target = burnTarget(importantDates);
  if (!target) return { days: null, monthDay: null, nextEvent: null };

  const nextEvent =
    [...(importantDates ?? [])]
      .map((row) => ({ row, dt: parseLocalNoon(row.date) }))
      .filter((x) => x.dt >= today && x.dt < target && !BURN_WEEK_TITLE_PATTERN.test(x.row.title))
      .sort((a, b) => a.dt.getTime() - b.dt.getTime())[0]?.row.title ?? null;

  const monthDay = target.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const ms = target.getTime() - today.getTime();
  const days = Math.max(0, Math.round(ms / 86400000));
  return { days, monthDay, nextEvent };
}
