import { afterEach, expect, it, vi } from 'vitest';
import { upcomingCampDates } from '@/lib/home-dates';

const event = (id: string, date: string, title = id) => ({ id, date, title, is_visible: true });
afterEach(() => vi.useRealTimers());

it('orders upcoming dates, includes today, and limits the preview without mutating source data', () => {
  const rows = [event('late', '2026-08-24'), event('past', '2026-08-01'), event('next', '2026-08-20'), event('today', '2026-08-15')];
  expect(upcomingCampDates(rows, '2026-08-15').map(row => row.id)).toEqual(['today', 'next']);
  expect(rows[0].id).toBe('late');
});
it('rejects hidden, missing, malformed, and rolled-over dates', () => {
  expect(upcomingCampDates(undefined)).toEqual([]);
  const rows = [event('invalid', 'not-a-date'), event('rollover', '2026-02-30'), event('timestamp', '2026-08-20T00:00:00Z'), { ...event('hidden', '2026-08-20'), is_visible: false }, { ...event('unknown', '2026-08-20'), is_visible: null }];
  expect(upcomingCampDates(rows, '2026-01-01')).toEqual([]);
});
it('supports leap days and uses stable tie breakers', () => {
  const rows = [event('z', '2028-02-29', 'B'), event('b', '2028-02-29', 'A'), event('a', '2028-02-29', 'A')];
  expect(upcomingCampDates(rows, '2028-02-29').map(row => row.id)).toEqual(['a', 'b']);
});
it('uses the local calendar day rather than a UTC day or guessed camp year', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 7, 15, 23, 30));
  expect(upcomingCampDates([event('today', '2026-08-15'), event('next-year', '2027-01-01')]).map(row => row.id)).toEqual(['today', 'next-year']);
});
