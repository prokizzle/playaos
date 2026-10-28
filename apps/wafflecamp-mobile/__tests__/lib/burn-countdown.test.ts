import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { burnTarget, type BurnCountdownDate, nextBurnCountdown } from '@/lib/burn-countdown';

function date(iso: string): BurnCountdownDate {
  return { title: 'fixture', date: iso };
}

describe('burnTarget', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 19, 8, 0, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('uses the upcoming "Burn Week" entry from important_dates', () => {
    const dates = [
      { ...date('2026-07-19'), title: 'Camp Zoom' },
      { ...date('2026-08-30'), title: 'Burn Week' },
      { ...date('2026-08-30'), title: 'Gate Opens' },
    ];
    const target = burnTarget(dates);
    expect(target?.getFullYear()).toBe(2026);
    expect(target?.getMonth()).toBe(7); // August (0-indexed)
    expect(target?.getDate()).toBe(30);
  });

  it('matches "Burn Week" case-insensitively and with flexible spacing', () => {
    const dates = [{ ...date('2026-09-01'), title: 'BURN  WEEK 2026' }];
    expect(burnTarget(dates)?.getDate()).toBe(1);
  });

  it('ignores past Burn Week entries and falls forward to next upcoming one', () => {
    const dates = [
      { ...date('2025-08-25'), title: 'Burn Week' },
      { ...date('2026-08-30'), title: 'Burn Week' },
    ];
    const target = burnTarget(dates);
    expect(target?.getFullYear()).toBe(2026);
    expect(target?.getDate()).toBe(30);
  });

  it.each([[], undefined, [{ title: 'Burn Week', date: 'invalid' }], [{ title: 'Burn Week', date: '2025-08-25' }]])('does not invent a target for %j', (dates) => {
    expect(burnTarget(dates)).toBeUndefined();
    expect(nextBurnCountdown(dates)).toEqual({ days: null, monthDay: null, nextEvent: null });
  });

});

describe('nextBurnCountdown', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 19, 8, 0, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('counts days from today to the Burn Week date in important_dates', () => {
    const dates = [{ ...date('2026-08-30'), title: 'Burn Week' }];
    const { days, monthDay } = nextBurnCountdown(dates);
    // 2026-06-19 → 2026-08-30 = 72 days
    expect(days).toBe(72);
    expect(monthDay).toBe('Aug 30');
  });

  it('surfaces the next event title that falls before Burn Week', () => {
    const dates = [
      { ...date('2026-07-19'), title: 'Camp Zoom Call' },
      { ...date('2026-08-02'), title: 'Camp Zoom Call 2' },
      { ...date('2026-08-30'), title: 'Burn Week' },
    ];
    expect(nextBurnCountdown(dates).nextEvent).toBe('Camp Zoom Call');
  });

  it('returns nextEvent: null when nothing is scheduled before Burn Week', () => {
    const dates = [{ ...date('2026-08-30'), title: 'Burn Week' }];
    expect(nextBurnCountdown(dates).nextEvent).toBeNull();
  });
});
