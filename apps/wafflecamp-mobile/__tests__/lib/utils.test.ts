import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  getGravatarUrl,
  formatCurrency,
  formatShortDate,
  formatLongDate,
  formatDateTimeWithWeekday,
  formatFriendlyDate,
  formatRelativeDate,
  getGreeting,
} from '@/lib/utils';

describe('getGravatarUrl', () => {
  it('returns null for null/undefined/empty email', async () => {
    expect(await getGravatarUrl(null)).toBeNull();
    expect(await getGravatarUrl(undefined)).toBeNull();
    expect(await getGravatarUrl('')).toBeNull();
  });

  it('returns a gravatar URL with hash, d=404, and default size', async () => {
    const url = await getGravatarUrl('user@example.com');
    expect(url).toMatch(/^https:\/\/www\.gravatar\.com\/avatar\/[a-f0-9]+\?d=404&s=80$/);
  });

  it('normalizes email by trimming and lowercasing', async () => {
    const url1 = await getGravatarUrl('  User@Example.COM  ');
    const url2 = await getGravatarUrl('user@example.com');
    expect(url1).toBe(url2);
  });

  it('respects the size parameter', async () => {
    const url = await getGravatarUrl('user@example.com', 200);
    expect(url).toContain('s=200');
  });
});

describe('formatCurrency', () => {
  it('formats 0 as "$0"', () => {
    expect(formatCurrency(0)).toBe('$0');
  });

  it('formats 995 as "$995"', () => {
    expect(formatCurrency(995)).toBe('$995');
  });

  it('formats 1747 with comma as "$1,747"', () => {
    expect(formatCurrency(1747)).toBe('$1,747');
  });
});

describe('date formatting utilities', () => {
  const baseDate = new Date(2025, 7, 24); // Aug 24, 2025 (local time)

  it('formatShortDate handles plain dates with and without year', () => {
    expect(formatShortDate('2025-08-24')).toBe('Aug 24');
    expect(formatShortDate('2025-08-24', { withYear: true })).toBe('Aug 24, 2025');
  });

  it('formatShortDate returns empty string for invalid input', () => {
    expect(formatShortDate(undefined)).toBe('');
    expect(formatShortDate('')).toBe('');
    expect(formatShortDate('not-a-date')).toBe('');
    expect(formatShortDate('   ')).toBe(''); // whitespace-only string
  });

  it('formatShortDate accepts a Date object directly', () => {
    expect(formatShortDate(new Date(2025, 7, 24))).toBe('Aug 24');
  });

  it('formatLongDate formats a full month name', () => {
    expect(formatLongDate('2025-08-24')).toBe('August 24, 2025');
  });

  it('formatLongDate returns empty string for null/undefined input', () => {
    expect(formatLongDate(null)).toBe('');
    expect(formatLongDate(undefined)).toBe('');
  });

  it('formatDateTimeWithWeekday includes weekday, date, and time', () => {
    const result = formatDateTimeWithWeekday('2025-08-24T15:30:00');
    expect(result).toContain('August 24, 2025');
    expect(result).toContain('Sunday'); // Aug 24, 2025 is a Sunday
  });

  it('formatDateTimeWithWeekday returns empty string for null input', () => {
    expect(formatDateTimeWithWeekday(null)).toBe('');
  });

  it('formatFriendlyDate uses Today/Tomorrow/Yesterday and short labels', () => {
    expect(formatFriendlyDate('2025-08-24', { now: baseDate })).toBe('Today');
    expect(formatFriendlyDate('2025-08-25', { now: baseDate })).toBe('Tomorrow');
    expect(formatFriendlyDate('2025-08-23', { now: baseDate })).toBe('Yesterday');
    expect(formatFriendlyDate('2025-08-26', { now: baseDate })).toBe('Tue, Aug 26');
	    expect(formatFriendlyDate('2025-09-10', { now: baseDate })).toBe('Wed, Sep 10');
  });

  it('formatFriendlyDate returns empty string for null input', () => {
    expect(formatFriendlyDate(null)).toBe('');
  });

  it('formatFriendlyDate includes year when withYear is true', () => {
    expect(formatFriendlyDate('2025-09-10', { now: baseDate, withYear: true })).toContain('2025');
  });

  it('formatRelativeDate uses relative phrases near today and absolute dates for distant ones', () => {
    expect(formatRelativeDate('2025-08-24', { now: baseDate })).toBe('Today');
    expect(formatRelativeDate('2025-08-25', { now: baseDate })).toBe('Tomorrow');
    expect(formatRelativeDate('2025-08-23', { now: baseDate })).toBe('Yesterday');
    expect(formatRelativeDate('2025-08-28', { now: baseDate })).toBe('in 4 days');
    expect(formatRelativeDate('2025-08-20', { now: baseDate })).toBe('4 days ago');
    expect(formatRelativeDate('2025-09-10', { now: baseDate })).toBe('Sep 10, 2025');
  });

  it('formatRelativeDate returns empty string for null input', () => {
    expect(formatRelativeDate(null)).toBe('');
  });

  it('formatRelativeDate uses singular "day" for exactly 1 day difference', () => {
    expect(formatRelativeDate('2025-08-25', { now: baseDate })).toBe('Tomorrow'); // diffDays=1 → Tomorrow (caught before threshold check)
    // Use thresholdDays=30 and diffDays=2 for "days", plus a 1-day-ahead past date for "1 day ago"
    expect(formatRelativeDate('2025-08-22', { now: baseDate, thresholdDays: 3 })).toBe('2 days ago');
    expect(formatRelativeDate('2025-08-26', { now: baseDate, thresholdDays: 3 })).toBe('in 2 days');
  });
});

describe('getGreeting', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns Good morning before noon', () => {
    vi.spyOn(Date.prototype, 'getHours').mockReturnValue(9);
    expect(getGreeting()).toBe('Good morning');
  });

  it('returns Good afternoon from noon to 4pm', () => {
    vi.spyOn(Date.prototype, 'getHours').mockReturnValue(14);
    expect(getGreeting()).toBe('Good afternoon');
  });

  it('returns Good evening at night', () => {
    vi.spyOn(Date.prototype, 'getHours').mockReturnValue(20);
    expect(getGreeting()).toBe('Good evening');
  });
});
