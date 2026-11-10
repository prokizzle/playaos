import type { NextResponse } from "next/server";

/**
 * Cache headers for responses that carry or depend on the session (playa-0i3qp.11.92).
 *
 * `@supabase/ssr` calls `setAll(cookiesToSet, headers)`. The `headers` must go on any
 * response that sets auth cookies, so a shared cache never serves one user's session
 * to another. The library hands them over only on a client's first cookie write, so
 * they are recorded once and applied to every response the request builds afterwards.
 *
 * Mirrors `@playa-os/shared/supabase-cache-headers`, which this app cannot import.
 */

/** Sent on a response that depends on who is asking, whether or not the session was refreshed. */
export const SESSION_NO_STORE_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  "Cache-Control": "private, no-cache, no-store, max-age=0, must-revalidate",
  Expires: "0",
  Pragma: "no-cache",
});

export interface SupabaseCacheHeaders {
  /** Pass as the second argument of `setAll`. */
  record(headers: Record<string, string> | undefined): void;
  /** Copy the recorded library headers onto `response`. No-op until `record` saw some. */
  applyTo(response: NextResponse): NextResponse;
}

export function createSupabaseCacheHeaders(): SupabaseCacheHeaders {
  let recorded: Readonly<Record<string, string>> = {};
  return {
    record(headers) {
      if (headers) recorded = { ...recorded, ...headers };
    },
    applyTo(response) {
      return setHeaders(response, recorded);
    },
  };
}

/** Mark a session-dependent response `private, no-store`, every time. */
export function applySessionNoStore(response: NextResponse): NextResponse {
  return setHeaders(response, SESSION_NO_STORE_HEADERS);
}

function setHeaders(response: NextResponse, headers: Readonly<Record<string, string>>): NextResponse {
  for (const [name, value] of Object.entries(headers)) {
    response.headers.set(name, value);
  }
  return response;
}
