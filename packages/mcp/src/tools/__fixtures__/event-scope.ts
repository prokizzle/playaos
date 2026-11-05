/**
 * Shared fixtures for event-scope tool tests (ADR-132). `mockEventScope` stands in for the
 * shared `resolveEventScope` rule, which has its own unit tests in portal-data:
 *
 * - EVENT.id, or year 2026 -> the event
 * - any other eventId -> event_not_found (a foreign or unknown event)
 * - year 2027 -> event_required with two candidates
 * - a year outside 2000-2100 -> invalid_year
 * - any other year -> annual
 */

export const EVENT = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  name: "Burn 2026",
  slug: "burn-2026",
  status: "published",
  startDate: "2026-08-30",
  endDate: "2026-09-07",
};
export const SECOND_EVENT = {
  id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  name: "Regional 2027",
  slug: "regional-2027",
  status: "published",
  startDate: "2027-05-01",
  endDate: "2027-05-04",
};
export const FOREIGN_EVENT_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
export const MATCHED_YEAR = 2026;
export const AMBIGUOUS_YEAR = 2027;
export const ANNUAL_YEAR = 2019;

export async function mockEventScope({ year, eventId }: { orgId: string; year?: number; eventId?: string }) {
  if (year !== undefined && (year < 2000 || year > 2100)) return { status: "invalid_year", year };
  if (eventId === EVENT.id) return { status: "event", event: EVENT };
  if (eventId !== undefined) return { status: "event_not_found", eventId };
  if (year === MATCHED_YEAR) return { status: "event", event: EVENT };
  if (year === AMBIGUOUS_YEAR) {
    return { status: "event_required", year, candidates: [EVENT, { ...SECOND_EVENT, startDate: "2027-08-01" }] };
  }
  if (year === undefined) return { status: "scope_required" };
  return { status: "annual", year };
}

/** Stands in for `getEventCampYear`: the start year (no legacy camp-year mapping in these fixtures). */
export async function mockEventCampYear(_orgId: string, event: { startDate: string | null }) {
  return event.startDate ? Number(event.startDate.slice(0, 4)) : null;
}

export interface ToolResultLike {
  content: Array<{ text: string }>;
  isError?: boolean;
}

/** Parse an event-scope tool error into its `{ error, code, details }` envelope. */
export function scopeError(result: ToolResultLike): { error: string; code: string; details?: Record<string, unknown> } {
  if (result.isError !== true) throw new Error(`expected a tool error, got ${result.content[0]?.text}`);
  return JSON.parse(result.content[0]?.text ?? "{}");
}
