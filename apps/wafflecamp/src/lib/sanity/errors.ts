/**
 * Classifiers for Sanity client error shapes.
 *
 * `isSanityUnauthorizedError` covers expired/missing read tokens. `isTransientSanityError`
 * covers failures that belong to the network or to Sanity's CDN rather than to our code —
 * a connect timeout to `apicdn.sanity.io`, a dropped socket, a 5xx or a 429. Those happen
 * to healthy deployments (WAFFLES-ADMIN-9X: an uptime probe caught a 10s connect timeout
 * while every neighbouring query on the same render returned 200), so marketing pages
 * degrade to their fallbacks and the failure is logged as a warning instead of paging
 * Sentry like an application fault.
 *
 * Unclassified failures stay loud: a `fetch failed` with no transport detail on its cause,
 * a DNS failure for a mistyped `projectId`, a GROQ parse error.
 */

interface SanityErrorShape {
  name?: unknown;
  code?: unknown;
  message?: unknown;
  status?: unknown;
  statusCode?: unknown;
  cause?: unknown;
  isNetworkError?: unknown;
}

/** Transport-level codes: undici (`UND_ERR_*`), node net, and get-it's own timeouts. */
const TRANSIENT_ERROR_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ECONNABORTED",
  "EPIPE",
  "ETIMEDOUT",
  "ESOCKETTIMEDOUT",
  "EHOSTUNREACH",
  "ENETDOWN",
  "ENETUNREACH",
  "EAI_AGAIN",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
]);

/** undici names its connect/socket failures; @sanity/client names its own 5xx wrapper. */
const TRANSIENT_ERROR_NAMES = new Set([
  "ConnectTimeoutError",
  "HeadersTimeoutError",
  "BodyTimeoutError",
  "SocketError",
  "ServerError",
]);

/** `TypeError: fetch failed` -> cause (`ConnectTimeoutError`) -> cause ... */
const MAX_CAUSE_DEPTH = 5;

function asSanityError(error: unknown): SanityErrorShape | null {
  if (!error || typeof error !== "object") return null;
  return error as SanityErrorShape;
}

function isTransientNode(error: SanityErrorShape): boolean {
  if (typeof error.code === "string" && TRANSIENT_ERROR_CODES.has(error.code)) return true;
  if (typeof error.name === "string" && TRANSIENT_ERROR_NAMES.has(error.name)) return true;
  // get-it flags its own transport failures; undici leaves no marker on the wrapper.
  if (error.isNetworkError === true) return true;
  // Do NOT treat a bare `fetch failed` as transport-level here: undici wraps *every*
  // fetch failure that way, including permanent ones (DNS `ENOTFOUND` for a mistyped
  // projectId). The status has to be read off `cause` in the walk below; a `fetch failed`
  // with no classified cause stays loud by design.

  const status = typeof error.statusCode === "number" ? error.statusCode : error.status;
  if (status === 429) return true;
  if (typeof status === "number" && status >= 500) return true;

  return false;
}

/**
 * True when a Sanity failure is transient infrastructure rather than an application fault.
 * Walks the `cause` chain because undici hides the real error one level down.
 */
export function isTransientSanityError(error: unknown): boolean {
  let current = asSanityError(error);

  for (let depth = 0; depth <= MAX_CAUSE_DEPTH && current; depth += 1) {
    if (isTransientNode(current)) return true;
    current = asSanityError(current.cause);
  }

  return false;
}

export const isSanityUnauthorizedError = (error: unknown): boolean => {
  if (!(error instanceof Error)) {
    return false;
  }

  const statusCode = "statusCode" in error ? error.statusCode : undefined;
  const status = "status" in error ? error.status : undefined;
  const message = error.message.toLowerCase();

  return (
    statusCode === 401 || status === 401 || message.includes("unauthorized") || message.includes("session not found")
  );
};
