/**
 * Cache headers for responses that carry a Supabase session (playa-0i3qp.11.92).
 *
 * `@supabase/ssr` calls `setAll(cookiesToSet, headers)`. The `headers` are the
 * no-cache headers that must go on any response that sets auth cookies, so a
 * shared cache can never serve one user's session cookie to another user. The
 * library hands them over only on a client's first cookie write, so record them
 * once and apply them to every response the request builds afterwards.
 */

/**
 * Sent on a response that depends on who is asking (a redirect to login, a
 * role gate), whether or not the session was refreshed.
 */
export const SESSION_NO_STORE_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  "Cache-Control": "private, no-cache, no-store, max-age=0, must-revalidate",
  Expires: "0",
  Pragma: "no-cache",
});

interface HasHeaders {
  headers: Headers;
}

export interface SupabaseCacheHeaders {
  /** Pass as the second argument of `setAll`. */
  record(headers: Record<string, string> | undefined): void;
  /** Copy the recorded library headers onto `response`. No-op until `record` saw some. */
  applyTo<T extends HasHeaders>(response: T): T;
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
export function applySessionNoStore<T extends HasHeaders>(response: T): T {
  return setHeaders(response, SESSION_NO_STORE_HEADERS);
}

function setHeaders<T extends HasHeaders>(response: T, headers: Readonly<Record<string, string>>): T {
  for (const [name, value] of Object.entries(headers)) {
    response.headers.set(name, value);
  }
  return response;
}
