/**
 * Returns true if a meeting has at least one date option in the future.
 */
export function hasFutureDate(
  meetingDateOptions: ReadonlyArray<{ startsAt: string }>,
  now: Date = new Date(),
): boolean {
  return meetingDateOptions.some((opt) => new Date(opt.startsAt) >= now);
}
