/**
 * Shared event-scope rule for published contracts (ADR-132). REST, embed and MCP adapters all
 * call this so a year-only request means the same thing on every surface:
 *
 * - explicit eventId: the org-owned event, after checking any supplied year agrees with it
 * - year only, one candidate event: that event (compatible legacy call)
 * - year only, no candidate event: the annual path, unchanged (not an error)
 * - year only, several candidate events: event_required; never pick one
 *
 * It decides scope only. Member participation and lifecycle access stay with the caller.
 */

import { eventMatchesYear, getEventById, resolveYearOnlyEvent, type YearEventCandidate } from "@playa-os/db";

export interface EventScopeRequest {
  orgId: string;
  year?: number;
  eventId?: string;
}

export type EventScopeResolution =
  | { status: "event"; event: YearEventCandidate }
  | { status: "annual"; year: number }
  | { status: "event_required"; year: number; candidates: YearEventCandidate[] }
  | { status: "event_not_found"; eventId: string }
  | { status: "year_mismatch"; eventId: string; year: number }
  | { status: "invalid_year"; year: number }
  | { status: "scope_required" };

/** Camp years a contract may name. Matches the existing `/api/v1` year bounds. */
export const MIN_EVENT_SCOPE_YEAR = 2000;
export const MAX_EVENT_SCOPE_YEAR = 2100;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function resolveEventScope(request: EventScopeRequest): Promise<EventScopeResolution> {
  const { orgId, year, eventId } = request;
  // Checked before any query: an out-of-range year would build an invalid date literal.
  if (year !== undefined && !(Number.isInteger(year) && year >= MIN_EVENT_SCOPE_YEAR && year <= MAX_EVENT_SCOPE_YEAR)) {
    return { status: "invalid_year", year };
  }

  if (eventId !== undefined) {
    // A malformed ID cannot name an event; do not hand it to a uuid column.
    if (!UUID_PATTERN.test(eventId)) return { status: "event_not_found", eventId };
    const event = await getEventById(orgId, eventId);
    if (!event) return { status: "event_not_found", eventId };
    if (year !== undefined && !(await eventMatchesYear(orgId, eventId, year))) {
      return { status: "year_mismatch", eventId, year };
    }
    const { id, name, slug, status, startDate, endDate } = event;
    return { status: "event", event: { id, name, slug, status, startDate, endDate } };
  }

  if (year === undefined) return { status: "scope_required" };

  const resolution = await resolveYearOnlyEvent(orgId, year);
  switch (resolution.status) {
    case "matched":
      return { status: "event", event: resolution.event };
    case "missing":
      return { status: "annual", year };
    case "ambiguous":
      return { status: "event_required", year, candidates: resolution.candidates };
  }
}
