/**
 * Next.js fails a Server Action when the client sends an action ID that is missing
 * from the running deployment's action manifest — i.e. the browser is holding a page
 * built by an older (or newer) deployment than the one serving the request.
 *
 * This is framework deployment skew, not app code: every stack frame belongs to
 * Next.js internals, so there is nothing in our code to fix. The client self-heals
 * (GlobalErrorHandlers reloads the page once to pull the fresh bundle, WAFW-440);
 * the server-side capture that used to stay visible is filtered in
 * sentry.server.config.ts (WAFFLES-ADMIN-99 / WAFFLES-ADMIN-30).
 *
 * Markers: Next.js appends the docs URL to the message, and the sentence is the
 * human-readable half of the same error. Matching either keeps this working for
 * payloads that carry only one of the two.
 *
 * https://nextjs.org/docs/messages/failed-to-find-server-action
 */
const STALE_SERVER_ACTION_MARKERS = ["failed-to-find-server-action", "Failed to find Server Action"] as const;

function messageIncludesMarker(value: unknown): boolean {
  const message = typeof value === "string" ? value : undefined;
  if (!message) return false;

  return STALE_SERVER_ACTION_MARKERS.some((marker) => message.includes(marker));
}

/**
 * Returns true when `value` is Next.js' stale-server-action failure.
 *
 * Accepts anything that carries the message: a plain message string, an Error, a
 * DOM error event, or an arbitrary rejection reason.
 */
export function isStaleServerActionError(value: unknown): boolean {
  if (messageIncludesMarker(value)) return true;
  if (!value || typeof value !== "object") return false;

  return messageIncludesMarker((value as { message?: unknown }).message);
}

/** Minimal shape of the Sentry event fields this filter reads. */
interface StaleActionEventShape {
  message?: unknown;
  exception?: { values?: Array<{ value?: unknown } | undefined> } | undefined;
}

/** Minimal shape of the Sentry hint fields this filter reads. */
interface StaleActionHintShape {
  originalException?: unknown;
}

/**
 * Returns true when a Sentry event is Next.js' stale-server-action failure — from the
 * exception chain, the event message, or the original exception behind it.
 *
 * Used as the server-side `beforeSend` predicate. Structurally typed on purpose so the
 * check stays unit-testable without importing the Sentry SDK.
 */
export function isStaleServerActionEvent(event: StaleActionEventShape, hint?: StaleActionHintShape): boolean {
  const candidates: unknown[] = [event.message];
  for (const value of event.exception?.values ?? []) {
    candidates.push(value?.value);
  }
  candidates.push(hint?.originalException);

  return candidates.some(isStaleServerActionError);
}
