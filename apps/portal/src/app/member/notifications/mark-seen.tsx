"use client";

import { useEffect, useRef } from "react";

/**
 * Local no-op rather than the shared `pushNoop`.
 *
 * `pushNoop` lives in `@playa-os/portal-data/notifications/push`, which imports `dbAdmin` — so
 * importing it from a `"use client"` module drags the entire `postgres` driver into the client
 * bundle and fails the build outright. A one-line local function is the right answer here; the
 * `return` also keeps it out of reach of `noEmptyBlockStatements`.
 */
function ignoreRejection(): void {
  return;
}

/**
 * Fires the mark-seen action once after the inbox has rendered (PLA-984).
 *
 * Renders nothing. It exists because advancing the high-water mark is a mutation and the page is
 * a server component: doing it during render is both illegal and wrong for the member, who would
 * lose the unread styling on the notifications they just came to read.
 *
 * The ref guard matters in React strict mode, where effects run twice on mount. Marking seen is
 * idempotent server-side (the update uses `greatest(..., now())`), so a double call is harmless
 * — the guard just avoids the redundant round trip.
 */
export function MarkNotificationsSeen({ action }: { action: () => Promise<unknown> }) {
  const fired = useRef(false);

  useEffect(() => {
    if (fired.current) return;
    fired.current = true;
    // Deliberately not surfaced to the member: failing to advance a read marker is invisible
    // and self-correcting on the next visit. The action already logs via withErrorHandling.
    void action().catch(ignoreRejection);
  }, [action]);

  return null;
}
