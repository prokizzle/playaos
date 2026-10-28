/** Current camp year (calendar year of the event). */
export function campYear(): number {
  return new Date().getFullYear();
}

/**
 * Today's date as a local calendar date key, e.g. "2025-08-24".
 * Uses local date components so a user at 11pm in UTC-7 gets today's date,
 * not tomorrow's UTC date.
 */
export function localDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
