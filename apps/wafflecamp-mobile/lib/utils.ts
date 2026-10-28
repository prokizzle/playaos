import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';

const GRAVATAR_BASE = 'https://www.gravatar.com/avatar';
const _GRAVATAR_DEFAULT = `${GRAVATAR_BASE}/?d=mp&s=80`;

/**
 * Build a Gravatar URL from an email. Async because expo-crypto only exposes async MD5.
 * Best called during data fetching (e.g. in queryFn) rather than at render time.
 */
export async function getGravatarUrl(
  email: string | undefined | null,
  size: number = 80,
): Promise<string | null> {
  if (!email) return null;
  const hash = await digestStringAsync(CryptoDigestAlgorithm.MD5, email.trim().toLowerCase());
  return `${GRAVATAR_BASE}/${hash}?d=404&s=${size}`;
}

export function formatCurrency(amount: number): string {
  return `$${amount.toLocaleString()}`;
}

// ─── Date & Time Utilities ────────────────────────────────────────────────

type DateInput = string | Date | null | undefined;

function parseDateInput(input: DateInput): Date | null {
  if (!input) return null;
  if (input instanceof Date) return new Date(input.getTime());
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return null;

    // Handle plain date strings (e.g. "2025-08-24") as local dates at midnight
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      const [year, month, day] = trimmed.split('-').map(Number);
      if (!year || !month || !day) return null;
      return new Date(year, month - 1, day);
    }

    const timestamp = Date.parse(trimmed);
    if (!Number.isNaN(timestamp)) {
      return new Date(timestamp);
    }
  }
  return null;
}

function differenceInCalendarDays(target: Date, now: Date): number {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const oneDayMs = 24 * 60 * 60 * 1000;
  const diffMs = startOfDay(target).getTime() - startOfDay(now).getTime();
  return Math.round(diffMs / oneDayMs);
}

/**
 * Short, human-friendly date like "Aug 24" or "Aug 24, 2025".
 */
export function formatShortDate(input: DateInput, options: { withYear?: boolean } = {}): string {
  const date = parseDateInput(input);
  if (!date) return '';

  const { withYear = false } = options;
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(withYear ? { year: 'numeric' as const } : {}),
  });
}

/**
 * Long, explicit date like "August 24, 2025".
 */
export function formatLongDate(input: DateInput): string {
  const date = parseDateInput(input);
  if (!date) return '';

  return date.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

/**
 * Date + weekday + time, e.g. "Thursday, August 24, 2025, 3:30 PM".
 */
export function formatDateTimeWithWeekday(input: DateInput): string {
  const date = parseDateInput(input);
  if (!date) return '';

  return date.toLocaleString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/**
 * Friendly date for lists and dashboards.
 * Examples (assuming today is Aug 24):
 *  - "Today"
 *  - "Tomorrow"
 *  - "Yesterday"
 *  - "Tue, Aug 26" (within ~1 week)
 *  - "Sun, Aug 24" (for further dates)
 */
export function formatFriendlyDate(
  input: DateInput,
  options: { now?: Date; withYear?: boolean } = {},
): string {
  const date = parseDateInput(input);
  if (!date) return '';

  const { now = new Date(), withYear = false } = options;
  const diffDays = differenceInCalendarDays(date, now);

  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Tomorrow';
  if (diffDays === -1) return 'Yesterday';

  const baseOptions: Intl.DateTimeFormatOptions = {
    month: 'short',
    day: 'numeric',
    ...(withYear ? { year: 'numeric' as const } : {}),
  };

  if (Math.abs(diffDays) <= 6) {
    return date.toLocaleDateString('en-US', {
      weekday: 'short',
      ...baseOptions,
    });
  }

  return date.toLocaleDateString('en-US', {
    weekday: 'short',
    ...baseOptions,
  });
}

/**
 * Relative date for timelines and histories.
 * Examples (assuming today is Aug 24):
 *  - "Today"
 *  - "Tomorrow"
 *  - "Yesterday"
 *  - "in 3 days"
 *  - "2 days ago"
 *  - "Aug 24, 2025" (fallback for dates beyond the threshold)
 */
export function formatRelativeDate(
  input: DateInput,
  options: { now?: Date; thresholdDays?: number } = {},
): string {
  const date = parseDateInput(input);
  if (!date) return '';

  const { now = new Date(), thresholdDays = 7 } = options;
  const diffDays = differenceInCalendarDays(date, now);

  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Tomorrow';
  if (diffDays === -1) return 'Yesterday';

  if (Math.abs(diffDays) <= thresholdDays) {
    const abs = Math.abs(diffDays);
    const unit = abs === 1 ? 'day' : 'days';
    if (diffDays > 0) return `in ${abs} ${unit}`;
    return `${abs} ${unit} ago`;
  }

  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}
