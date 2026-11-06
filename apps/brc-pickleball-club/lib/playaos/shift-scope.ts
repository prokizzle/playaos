import { ApiClientError } from "@playaos/api-client";

export class ShiftEventUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ShiftEventUnavailableError";
  }
}

/**
 * The server owns year-to-event resolution (ADR-132): a year-only shift read returns the year's one
 * event's rows (of any status, or mapped by legacy camp-year provenance), the year's untagged annual
 * rows when no event matches, or 409 EVENT_REQUIRED when several events match. Resolving events here would diverge
 * from that rule, so callers send only the configured year.
 */
export function isAmbiguousShiftYear(error: unknown): boolean {
  return error instanceof ApiClientError && error.status === 409 && error.code === "EVENT_REQUIRED";
}

interface ScopedRow {
  eventId?: string | null;
  year: number;
}

/**
 * Returns a check that every row of one year-only read shares the single scope the server chose:
 * one event id throughout, or untagged rows of the requested year. It does not second-guess which
 * event that is. Stateful, so it also holds across pages of the same read.
 */
export function createShiftScopeCheck(year: number): (row: ScopedRow) => void {
  let scope: string | null | undefined;
  return (row) => {
    const eventId = row.eventId ?? null;
    if (scope === undefined) scope = eventId;
    if (eventId !== scope) throw new ShiftEventUnavailableError("Shift rows span more than one camp event.");
    if (eventId === null && row.year !== year)
      throw new ShiftEventUnavailableError("Annual shift rows do not match the camp year.");
  };
}
