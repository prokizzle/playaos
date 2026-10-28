import { localDateKey } from '@/lib/camp-year';

interface CampDate {
  id: string;
  title: string;
  date: string;
  is_visible: boolean | null;
}

/** Preview only real visible calendar dates; the API owns the selected camp year. */
export function upcomingCampDates(
  dates: CampDate[] | undefined,
  today = localDateKey(),
): CampDate[] {
  return [...(dates ?? [])]
    .filter((row) => {
      if (!row.is_visible || !/^\d{4}-\d{2}-\d{2}$/.test(row.date) || row.date < today)
        return false;
      const parsed = new Date(`${row.date}T12:00:00`);
      return !Number.isNaN(parsed.getTime()) && localDateKey(parsed) === row.date;
    })
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id),
    )
    .slice(0, 2);
}
