import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BIRTH_YEARS_AGO,
  formatBirthdayDisplay,
  isFutureIsoDate,
  isRealIsoDate,
  parseBirthdayOrDefault,
  toIsoDate,
  validateBirthdayInput,
} from '@/lib/birthday';

describe('birthday helpers', () => {
  it('recognizes real ISO calendar dates', () => {
    expect(isRealIsoDate('1990-01-15')).toBe(true);
    expect(isRealIsoDate('1990-02-31')).toBe(false);
    expect(isRealIsoDate('01/15/1990')).toBe(false);
  });

  it('detects future ISO dates', () => {
    expect(isFutureIsoDate('2999-01-15')).toBe(true);
    expect(isFutureIsoDate('1990-01-15')).toBe(false);
  });

  it('normalizes blank birthdays as undefined without an error', () => {
    expect(validateBirthdayInput('   ')).toEqual({ value: undefined });
  });

  it('returns an error for invalid birthdays', () => {
    expect(validateBirthdayInput('1990-02-31')).toEqual({
      value: undefined,
      error: 'Birthday must be a real date',
    });
  });

  it('returns an error for future birthdays', () => {
    expect(validateBirthdayInput('2999-01-15')).toEqual({
      value: undefined,
      error: 'Birthday must be in the past',
    });
  });

  it('returns the normalized birthday for valid values', () => {
    expect(validateBirthdayInput(' 1990-01-15 ')).toEqual({ value: '1990-01-15' });
  });
});

describe('toIsoDate', () => {
  it('renders a local Date as YYYY-MM-DD without timezone drift', () => {
    expect(toIsoDate(new Date(1990, 0, 15))).toBe('1990-01-15');
    expect(toIsoDate(new Date(1990, 11, 5))).toBe('1990-12-05');
  });
});

describe('formatBirthdayDisplay', () => {
  it('renders a stored ISO birthday in long form', () => {
    expect(formatBirthdayDisplay('1990-07-04')).toBe('July 4, 1990');
  });

  it('returns an empty string for missing or unparseable values', () => {
    expect(formatBirthdayDisplay('')).toBe('');
    expect(formatBirthdayDisplay('not-a-date')).toBe('');
  });
});

describe('parseBirthdayOrDefault', () => {
  it('parses a stored ISO birthday as a local date', () => {
    const parsed = parseBirthdayOrDefault('1990-07-04');
    expect(parsed.getFullYear()).toBe(1990);
    expect(parsed.getMonth()).toBe(6);
    expect(parsed.getDate()).toBe(4);
  });

  it('falls back to a plausible adult birth year when empty', () => {
    const fallbackYear = new Date().getFullYear() - DEFAULT_BIRTH_YEARS_AGO;
    expect(parseBirthdayOrDefault('').getFullYear()).toBe(fallbackYear);
    expect(parseBirthdayOrDefault('1990-02-31').getFullYear()).toBe(fallbackYear);
  });
});
