/**
 * The scope a caller resolved for a camp-year read or write (ADR-132, playa-0i3qp.11.5.8): the
 * camp year, plus the event when the request selected one. Portal-data never defaults it from the
 * org's active year or the clock; the caller's resolver owns that choice.
 */
export interface CampScope {
  year: number;
  eventId?: string;
}

/**
 * A read that filters on the event alone when one is selected, so an undated event needs no year
 * label; otherwise on the camp year's annual rows.
 */
export type EventOrYearScope = { eventId: string; year?: undefined } | { year: number; eventId?: undefined };
