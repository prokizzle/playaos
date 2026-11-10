import { NextResponse } from "next/server";

import type { ApiClientError } from "@playaos/api-client";

/**
 * A PlayaOS API error, passed on to the mobile client with its status, `code` and `details`
 * (playa-0i3qp.11.83). The client branches on the code: a 409 `EVENT_REQUIRED` carries
 * `details.candidates`, the events the member picks from (ADR-132).
 *
 * Only what the API's error body held goes out: its message, code and details. Never the error's
 * cause, stack or the upstream URL.
 */
export function apiClientErrorResponse(error: ApiClientError) {
  return NextResponse.json(
    {
      error: error.message,
      code: error.code,
      ...(error.details === undefined ? {} : { details: error.details }),
    },
    { status: error.status },
  );
}
