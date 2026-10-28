import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { campYear, localDateKey } from '@/lib/camp-year';

const originalTimezone = process.env.TZ;

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
  if (originalTimezone === undefined) {
    delete process.env.TZ;
  } else {
    process.env.TZ = originalTimezone;
  }
});

describe('campYear', () => {
  it('returns the current calendar year', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2025, 7, 24, 12, 0, 0));
    expect(campYear()).toBe(2025);
  });

  it('advances with the calendar year', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 15, 12, 0, 0));
    expect(campYear()).toBe(2026);
  });
});

describe('localDateKey', () => {
  it('returns ISO date string using local date components', () => {
    const date = new Date(2025, 7, 24, 15, 30, 0);
    expect(localDateKey(date)).toBe('2025-08-24');
  });

  it('uses current date when no argument given', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2025, 7, 24, 10, 0, 0));
    expect(localDateKey()).toBe('2025-08-24');
  });

  it('returns YYYY-MM-DD format', () => {
    const result = localDateKey(new Date(2025, 0, 5, 12, 0, 0));
    expect(result).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('pads single-digit month and day', () => {
    const date = new Date(2025, 0, 5, 12, 0, 0);
    expect(localDateKey(date)).toBe('2025-01-05');
  });

  it('uses local date components not UTC string representation', () => {
    process.env.TZ = 'America/Los_Angeles';
    const date = new Date('2025-08-24T23:30:00-07:00');
    expect(localDateKey(date)).toBe('2025-08-24');
  });
});
