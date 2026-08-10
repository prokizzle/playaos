/**
 * Headcount travel-date predicates shared by admin roster pages.
 *
 * Keep aligned with `daily_headcount.total_present`: attending members with both
 * dates known count only on days inside their stay. Unknown dates are not treated
 * as present on every day (the bug this module replaces).
 */

export interface TravelDates {
  arrivalDate?: string | null;
  departureDate?: string | null;
  /** Supabase / snake_case row shape */
  arrival_date?: string | null;
  departure_date?: string | null;
}

function normalizedDates(dates: TravelDates): { arrival: string | null; departure: string | null } {
  return {
    arrival: dates.arrivalDate ?? dates.arrival_date ?? null,
    departure: dates.departureDate ?? dates.departure_date ?? null,
  };
}

/** Whether a stay covers `date` (YYYY-MM-DD, lexicographically comparable). */
export function isPresentOnDate(dates: TravelDates, date: string): boolean {
  const { arrival, departure } = normalizedDates(dates);
  return Boolean(arrival && departure && arrival <= date && departure >= date);
}

export function hasUnknownTravelDates(dates: TravelDates): boolean {
  const { arrival, departure } = normalizedDates(dates);
  return !arrival || !departure;
}
