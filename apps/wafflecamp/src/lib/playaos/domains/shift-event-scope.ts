import { ApiClientError, type EventScopeParams, type ShiftAdminOperation } from "@playaos/api-client";

const DATE_YEAR = /^(\d{4})-\d{2}-\d{2}$/;

/** Year of a `YYYY-MM-DD` date, or undefined when it is not one. Never the server clock. */
export function yearOfDate(date: string | undefined): number | undefined {
  const match = date ? DATE_YEAR.exec(date) : null;
  return match ? Number(match[1]) : undefined;
}

/**
 * Shift reads and writes are event-scoped (ADR-132), and the API owns the year-to-event resolution: it
 * counts events of every status plus legacy camp-year mappings, which a client-side guess from the
 * published event list cannot reproduce. So this app sends only a year, or nothing at all so the API
 * applies its configured camp year, and reads the resolved `eventId` back from the response.
 */
export const yearScope = (year: number | undefined): EventScopeParams => (year === undefined ? {} : { year });

const hasScope = (input: EventScopeParams) => input.eventId !== undefined || input.year !== undefined;

/** The year a date-keyed admin operation acts in, or undefined when it has none or spans several. */
function operationYear(input: ShiftAdminOperation): number | undefined {
  switch (input.action) {
    case "create_shift":
      return yearOfDate(input.shiftDate);
    case "clear_day":
      return yearOfDate(input.date);
    case "copy_day":
      return yearOfDate(input.targetDate);
    case "bulk_create": {
      const years = new Set(input.dates.map(yearOfDate));
      // Mixed or malformed dates go through unscoped so the API answers its own 400.
      return years.size === 1 ? [...years][0] : undefined;
    }
    default:
      return undefined;
  }
}

/**
 * Adds the year of a date-keyed admin operation's own dates, so the API resolves that year's event.
 * Id-keyed actions and a caller's explicit scope pass through unchanged.
 */
export function scopeShiftOperation(input: ShiftAdminOperation): ShiftAdminOperation {
  const year = operationYear(input);
  if (year === undefined || hasScope(input as EventScopeParams)) return input;
  return { ...input, year } as ShiftAdminOperation;
}

/**
 * True for the API's 409 EVENT_REQUIRED: a year-only shift read or write named a camp year with more than one
 * event (ADR-132). Callers map it to an explicit "choose an event" state instead of an error boundary. Other 409s
 * (capacity, duplicates) are left to the caller. Structural fallback survives chunk-duplicated error classes.
 */
export function isAmbiguousShiftYear(error: unknown): boolean {
  const isApiError =
    error instanceof ApiClientError || (error instanceof Error && error.name === "ApiClientError" && "status" in error);
  if (!isApiError) return false;
  const { status, code } = error as ApiClientError;
  return status === 409 && code === "EVENT_REQUIRED";
}

/** User-facing text for an ambiguous camp year; `year` is omitted when the API resolved it. */
export function ambiguousShiftYearMessage(year?: number): string {
  const subject = year === undefined ? "The active camp year" : `Camp year ${year}`;
  return `${subject} has more than one camp event, so shifts cannot be shown for the year alone. Ask an admin to choose a single event for the year in PlayaOS.`;
}
