"use server";

import { cookies } from "next/headers";
import { EVENT_SELECTION_COOKIE, eventSelectionCookieOptions, formatEventRef, parseEventRef } from "./event-selection";

/**
 * Remember a link's event selection (#2509 review). A member page calls this only after its read
 * under that selection succeeded, so a pair the API rejects (an event of another year, a hidden
 * event) is never kept and a later page without the parameter does not land on it. A value the
 * middleware's parser would not accept is ignored. A client calling this with another value changes
 * only its own cookie, and the next read still checks the pair. A value the cookie already holds
 * is not written again.
 */
export async function rememberEventSelection(value: string): Promise<void> {
  const ref = parseEventRef(value);
  if (!ref) return;
  const formatted = formatEventRef(ref);
  const jar = await cookies();
  // Unchanged: no write, so no re-render of the page that called this.
  if (jar.get(EVENT_SELECTION_COOKIE)?.value === formatted) return;
  jar.set(EVENT_SELECTION_COOKIE, formatted, eventSelectionCookieOptions());
}
