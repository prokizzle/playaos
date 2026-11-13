import { expect } from "vitest";

/**
 * Hidden-event fixtures for member routes (ADR-128, playa-0i3qp.11.127): for a caller who does not
 * see drafts, a draft event must read exactly like an unknown id. Prime the portal-data
 * `resolveEventScope` mock with {@link resolveHiddenEventFixture}, send each of
 * {@link HIDDEN_EVENT_CASES}, and check the answers with {@link expectSameHiddenEvent404}.
 */
export const DRAFT_EVENT_ID = "71717171-7171-4717-8717-717171717171";
export const UNDATED_DRAFT_EVENT_ID = "72727272-7272-4727-8727-727272727272";
export const UNKNOWN_EVENT_ID = "73737373-7373-4737-8737-737373737373";
export const DRAFT_YEAR = 2027;

const draft = {
  id: DRAFT_EVENT_ID,
  name: "Draft",
  slug: "draft",
  status: "draft",
  startDate: `${DRAFT_YEAR}-08-29`,
  endDate: null,
};
const undatedDraft = { ...draft, id: UNDATED_DRAFT_EVENT_ID, slug: "undated-draft", startDate: null };

/** Stands in for portal-data `resolveEventScope` over an org with one dated and one undated draft. */
export async function resolveHiddenEventFixture({ year, eventId }: { year?: number; eventId?: string }) {
  if (eventId === undefined) return year === undefined ? { status: "scope_required" } : { status: "annual", year };
  const event = [draft, undatedDraft].find((candidate) => candidate.id === eventId);
  if (!event) return { status: "event_not_found", eventId };
  if (year !== undefined && event.startDate && Number(event.startDate.slice(0, 4)) !== year) {
    return { status: "year_mismatch", eventId, year };
  }
  return { status: "event", event };
}

/** The four requests that must all answer like an unknown event: `[label, params, the id sent]`. */
export const HIDDEN_EVENT_CASES: ReadonlyArray<readonly [string, { eventId: string; year?: number }, string]> = [
  ["a hidden draft id", { eventId: DRAFT_EVENT_ID, year: DRAFT_YEAR }, DRAFT_EVENT_ID],
  ["an unknown id", { eventId: UNKNOWN_EVENT_ID, year: DRAFT_YEAR }, UNKNOWN_EVENT_ID],
  ["a hidden draft with a mismatched year", { eventId: DRAFT_EVENT_ID, year: DRAFT_YEAR + 3 }, DRAFT_EVENT_ID],
  ["an undated draft", { eventId: UNDATED_DRAFT_EVENT_ID }, UNDATED_DRAFT_EVENT_ID],
];

/**
 * Every answer is 404, and the bodies are identical once the id each request sent is masked, so no
 * status, code, or message tells a hidden draft from an unknown id.
 */
export async function expectSameHiddenEvent404(responses: ReadonlyArray<readonly [Response, string]>) {
  const masked: string[] = [];
  for (const [response, eventId] of responses) {
    expect(response.status).toBe(404);
    masked.push(JSON.stringify(await response.json()).replaceAll(eventId, "<eventId>"));
  }
  expect(new Set(masked).size).toBe(1);
  expect(JSON.parse(masked[0] ?? "{}")).toEqual({ error: "Event not found: <eventId>", code: "NOT_FOUND" });
}

/** A query string for one case's params. */
export function caseQuery(params: { eventId: string; year?: number }): string {
  const query = new URLSearchParams({ eventId: params.eventId });
  if (params.year !== undefined) query.set("year", String(params.year));
  return query.toString();
}
