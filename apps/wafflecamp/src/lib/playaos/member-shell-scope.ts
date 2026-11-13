import { notFound } from "next/navigation";

import { ApiClientError, ApiErrorCode, type EventSummary } from "@playaos/api-client";
import { z } from "zod";

import { logError } from "@/lib/errors/logger";

import {
  type EventSelection,
  type EventSelectionScope,
  eventSelectionScope,
  formatEventRef,
  MAX_YEAR,
  MIN_YEAR,
} from "./event-selection";

/**
 * `scope` is the scope the value was read for: the shell and its pages compare it. `forget` names a
 * remembered selection the API refused, which the shell clears from the cookie. A pick's `events` is
 * `"unavailable"` when the camp's event list could not be read: the shell shows a notice, never an
 * empty picker.
 */
export type MemberShellLoad<T> =
  | { kind: "ready"; value: T; scope: EventSelectionScope | undefined; forget?: string }
  | { kind: "pick"; events: EventSummary[] | "unavailable"; year?: number };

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
 *   Each confirmed candidate carries the 409's year, so an undated event with no legacy year mapping
 *   still resolves. Without candidates, every published event is offered by id alone: the 409's year
 *   is not known to belong to them, and an event of another year would then fail the API's year check.
 * - A 400 on a selection means the pair no longer resolves (its event moved to another year, for
 *   example). A linked one is 404, as a hidden event. A remembered one is dropped: the shell reads the
 *   default scope and reports the cookie value to clear, so the member never sees a permanent error.
 *   A 400 on the default scope (no camp year configured) is not a selection problem and propagates.
 * - A failed `events.list` (it needs `org:read` on the server API key) is logged with its status and
 *   answers a pick with `events: "unavailable"`. It never reaches the error boundary and is never an
 *   empty picker that reads as "no event is open". Nothing is remembered on this path.
 */
export async function loadForEventSelection<T>(
  selection: EventSelection,
  load: (scope: EventSelectionScope | undefined) => Promise<T>,
  listPublishedEvents: () => Promise<EventSummary[]>,
): Promise<MemberShellLoad<T>> {
  if (selection.kind === "invalid") notFound();
  const scope = eventSelectionScope(selection);
  try {
    return { kind: "ready", value: await load(scope), scope };
  } catch (error) {
    if (!(error instanceof ApiClientError)) throw error;
    if (error.status === 400 && selection.kind === "event") {
      if (selection.source === "link") notFound();
      const fallback = await loadForEventSelection({ kind: "none" }, load, listPublishedEvents);
      return fallback.kind === "ready" ? { ...fallback, forget: formatEventRef(selection) } : fallback;
    }
    const eventRequired = error.status === 409 && error.code === ApiErrorCode.EVENT_REQUIRED;
    const missing = error.status === 404 && selection.kind === "event";
    if (missing && selection.source === "link") notFound();
    if (!eventRequired && !missing) throw error;
    const details = eventRequired ? eventRequiredDetails.safeParse(error.details).data : undefined;
    const candidates = details?.candidates?.length ? details.candidates : undefined;
    const published = await listPublishedEventsOrLog(listPublishedEvents);
    const events = published === "unavailable" ? published : pickerEvents(published, candidates);
    return { kind: "pick", events, ...(details && candidates ? { year: details.year } : {}) };
  }
}

async function listPublishedEventsOrLog(
  listPublishedEvents: () => Promise<EventSummary[]>,
): Promise<EventSummary[] | "unavailable"> {
  try {
    return await listPublishedEvents();
  } catch (error) {
    const status = error instanceof ApiClientError ? error.status : undefined;
    logError(error, { action: "loadForEventSelection/listPublishedEvents", extra: { status } });
    return "unavailable";
  }
}

function pickerEvents(published: EventSummary[], candidates: { id: string }[] | undefined): EventSummary[] {
  if (!candidates) return published;
  const ids = new Set(candidates.map((candidate) => candidate.id));
  return published.filter((event) => ids.has(event.id));
}
