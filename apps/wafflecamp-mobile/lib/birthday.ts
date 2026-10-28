export interface BirthdayValidationResult {
  value: string | undefined;
  error?: string;
}

export function isRealIsoDate(value: string): boolean {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(`${value}T00:00:00`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.getFullYear() === year &&
    date.getMonth() + 1 === month &&
    date.getDate() === day
  );
}

export function isFutureIsoDate(value: string): boolean {
  const date = new Date(`${value}T00:00:00`);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return date > today;
}

/** Where the picker opens when there's no birthday yet — a plausible adult age. */
export const DEFAULT_BIRTH_YEARS_AGO = 30;

/**
 * Serializes a Date to YYYY-MM-DD using its local calendar fields.
 * `toISOString()` would shift the day for anyone west of UTC.
 */
export function toIsoDate(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Human-readable form of a stored birthday, e.g. "July 4, 1990". */
export function formatBirthdayDisplay(value: string): string {
  if (!isRealIsoDate(value)) return '';
  // Explicit locale: the rest of the app formats dates as en-US (lib/utils.ts),
  // and a device-derived locale would make the same draft render differently.
  return new Date(`${value}T00:00:00`).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

/** The date the picker should open on, given the currently stored value. */
export function parseBirthdayOrDefault(value: string): Date {
  if (isRealIsoDate(value)) return new Date(`${value}T00:00:00`);
  const fallback = new Date();
  fallback.setFullYear(fallback.getFullYear() - DEFAULT_BIRTH_YEARS_AGO);
  return fallback;
}

export function validateBirthdayInput(value: string): BirthdayValidationResult {
  const birthday = value.trim();
  if (!birthday) return { value: undefined };
  if (!isRealIsoDate(birthday)) return { value: undefined, error: 'Birthday must be a real date' };
  if (isFutureIsoDate(birthday)) return { value: undefined, error: 'Birthday must be in the past' };
  return { value: birthday };
}
