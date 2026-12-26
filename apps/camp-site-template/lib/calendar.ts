// Month grid for the events calendar. Dates are ISO "YYYY-MM-DD" strings handled in UTC, so the
// grid does not shift with the server's time zone.

export interface CalendarItem {
  id: string;
  title: string;
  /** First day, "YYYY-MM-DD". */
  start: string;
  /** Last day, inclusive; null for a single day. */
  end: string | null;
}

export interface CalendarDay {
  date: string;
  inMonth: boolean;
  items: CalendarItem[];
}

export interface CalendarMonth {
  /** "YYYY-MM". */
  month: string;
  weeks: CalendarDay[][];
}

const DAY_MS = 86_400_000;
const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10);
const dayTime = (date: string) => Date.parse(`${date.slice(0, 10)}T00:00:00Z`);

/** Every month, "YYYY-MM", that an item touches, in order. */
export function monthsCovered(items: readonly CalendarItem[]): string[] {
  const months = new Set<string>();
  for (const item of items) {
    const end = dayTime(item.end ?? item.start);
    for (let time = dayTime(item.start); time <= end; time += DAY_MS) months.add(isoDay(time).slice(0, 7));
  }
  return [...months].sort();
}

/** A Sunday-first grid of whole weeks covering `month`, with each day's items. */
export function buildMonth(month: string, items: readonly CalendarItem[]): CalendarMonth {
  const first = dayTime(`${month}-01`);
  const firstWeekday = new Date(first).getUTCDay();
  const start = first - firstWeekday * DAY_MS;
  const weeks: CalendarDay[][] = [];
  for (let time = start; weeks.length === 0 || isoDay(time).slice(0, 7) === month; ) {
    const week: CalendarDay[] = [];
    for (let day = 0; day < 7; day++, time += DAY_MS) {
      const date = isoDay(time);
      week.push({ date, inMonth: date.slice(0, 7) === month, items: items.filter((item) => covers(item, date)) });
    }
    weeks.push(week);
  }
  return { month, weeks };
}

function covers(item: CalendarItem, date: string): boolean {
  const end = (item.end ?? item.start).slice(0, 10);
  return item.start.slice(0, 10) <= date && date <= end;
}
