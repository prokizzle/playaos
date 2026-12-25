import { NextResponse } from "next/server";

import type { ApiClientError } from "@playaos/api-client";

/**
 * A PlayaOS API error, passed on to the mobile client with its status, `code` and `details`
 * (playa-0i3qp.11.83). The client branches on the code: a 409 `EVENT_REQUIRED` carries
 * `details.candidates`, the events the member picks from (ADR-132).
 *
 * Only what the API's error body held goes out: its message, code and details. Never the error's
 * cause, stack or the upstream URL. A stale-event 404 goes out with the canonical message.
 */
/** The message the mobile client matches for a stale event (ADR-132). */
export const EVENT_NOT_FOUND = "Event not found";
/**
 * PlayaOS answers an `eventId` the member cannot see with 404 NOT_FOUND and the resolver's message,
 * `NotFoundError("Event", eventId)`: "Event not found: <id>". The bare form is accepted too. A
 * missing item has the same code and the error has no resource field, so the message is the only
 * signal. "Event not found in this organization" and other longer messages do not match.
 */
const EVENT_NOT_FOUND_MESSAGE = /^Event not found(?::\s*\S+)?$/;

/** Whether a PlayaOS error is the 404 for the event sent. */
export function isEventNotFound(error: ApiClientError): boolean {
  return error.status === 404 && EVENT_NOT_FOUND_MESSAGE.test(error.message);
}

export function apiClientErrorResponse(error: ApiClientError) {
  return NextResponse.json(
    {
      // The id is dropped: it is the one the client sent, and the client matches the bare message.
      error: isEventNotFound(error) ? EVENT_NOT_FOUND : error.message,
      code: error.code,
      ...(error.details === undefined ? {} : { details: error.details }),
    },
    {
      status: error.status,
      // On a 429, pass the API's Retry-After on so the client can back off.
      ...(error.status === 429 && error.retryAfter !== undefined
        ? { headers: { "Retry-After": String(error.retryAfter) } }
        : {}),
    },
  );
}
