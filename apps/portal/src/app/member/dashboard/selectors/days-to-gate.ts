/**
 * Whole days from `now` to the active-year `startedAt`. Null if no startedAt
 * or the gate is already past.
 */
const MS_PER_DAY = 1000 * 60 * 60 * 24;

export function daysToGate(startedAt: Date | string | null | undefined, now: Date): number | null {
  if (!startedAt) return null;
  const start = typeof startedAt === "string" ? new Date(startedAt) : startedAt;
  if (start <= now) return null;
  return Math.ceil((start.getTime() - now.getTime()) / MS_PER_DAY);
}
