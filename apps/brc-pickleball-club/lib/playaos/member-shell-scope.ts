import { notFound } from "next/navigation";

import { ApiClientError, ApiErrorCode, type EventSummary } from "@playaos/api-client";
import { z } from "zod";

import { type EventSelection, eventSelectionScope, MAX_YEAR, type MemberShellScope, MIN_YEAR } from "./event-selection";

export type MemberShellLoad<T> =
  | { kind: "ready"; value: T }
  | { kind: "pick"; events: EventSummary[]; year?: number };

/** The 409 body is unvalidated: only a year the link parser accepts and candidate ids are read from it. */
const eventRequiredDetails = z.object({
  year: z.number().int().min(MIN_YEAR).max(MAX_YEAR),
  candidates: z.array(z.object({ id: z.string() })).optional(),
});

/**
 * Load a member-shell read for the request's selected event (playa-0i3qp.11.109).
 * - An invalid link selection, or a linked event the API does not show this member, is 404.
 * - A year with several events (409 EVENT_REQUIRED), or a remembered event that is gone, asks the
 *   member to pick one. The 409's candidate ids decide which events are offered; names and dates come
 *   only from the camp's published `events.list`, so a draft named in the error body is never shown.
 *   Without candidates, every published event is offered. Each choice carries the 409's year, so an
 *   undated event with no legacy year mapping still resolves.
 * - A failed `events.list` (it needs `org:read` on the server API key) propagates to the error
 *   boundary, never an empty picker that reads as "no event is open".
 */
export async function loadForEventSelection<T>(
  selection: EventSelection,
  load: (scope: MemberShellScope) => Promise<T>,
  listPublishedEvents: () => Promise<EventSummary[]>,
): Promise<MemberShellLoad<T>> {
  if (selection.kind === "invalid") notFound();
  try {
    return { kind: "ready", value: await load(eventSelectionScope(selection)) };
  } catch (error) {
    if (!(error instanceof ApiClientError)) throw error;
    const eventRequired = error.status === 409 && error.code === ApiErrorCode.EVENT_REQUIRED;
    const missing = error.status === 404 && selection.kind === "event";
    if (missing && selection.source === "link") notFound();
    if (!eventRequired && !missing) throw error;
    const details = eventRequired ? eventRequiredDetails.safeParse(error.details).data : undefined;
    const candidates = details?.candidates?.length ? details.candidates : undefined;
    const events = pickerEvents(await listPublishedEvents(), candidates);
    return { kind: "pick", events, ...(details && candidates ? { year: details.year } : {}) };
  }
}

function pickerEvents(published: EventSummary[], candidates: { id: string }[] | undefined): EventSummary[] {
  if (!candidates) return published;
  const ids = new Set(candidates.map((candidate) => candidate.id));
  return published.filter((event) => ids.has(event.id));
}
