import type { DuesStatus, EventScopeParams } from "@playaos/api-client";

/**
 * Which dues a widget shows (ADR-132, playa-0i3qp.11.10): one event, or one year that has no event
 * (the annual path). Two events can share a year, so "the latest year" no longer names a single dues
 * row. An event may also carry `year`: the API needs it as the label for an event with no start date
 * (400 without it). The row is still chosen by `eventId`, never by that year.
 */
export type DuesScope =
  | { readonly eventId: string; readonly year?: number }
  | { readonly year: number; readonly eventId?: never };

/** The `/dues` query parameters for a scope. */
export function duesScopeParams(scope: DuesScope): EventScopeParams {
  if (scope.eventId === undefined) return { year: scope.year };
  return scope.year === undefined ? { eventId: scope.eventId } : { eventId: scope.eventId, year: scope.year };
}

/**
 * The row for exactly this scope, or null. An event matches its own `eventId` (its `year` is only a
 * label); a year matches only an annual row (no `eventId`), never an event in that year.
 */
export function selectDuesRow(rows: readonly DuesStatus[] | undefined, scope: DuesScope): DuesStatus | null {
  if (!rows) return null;
  const match =
    scope.eventId !== undefined
      ? rows.find((row) => row.eventId === scope.eventId)
      : rows.find((row) => row.year === scope.year && (row.eventId ?? null) === null);
  return match ?? null;
}
