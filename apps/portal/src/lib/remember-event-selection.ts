"use server";

import { cookies } from "next/headers";

import {
  EVENT_CONTEXT_COOKIE,
  eventContextCookieOptions,
  formatEventContextPreference,
  parseEventContextPreference,
} from "./event-context-cookie";

/**
 * Remember the member's link selection (playa-0i3qp.11.124, ADR-132). The member shell calls this
 * only after it rendered ready under that selection, so a selection the request scope rejected (an
 * unknown or hidden event, another camp year) is never kept and a later paramless page does not
 * land on it. Portal middleware never writes the cookie on /member/*.
 *
 * - An event ID or `year:<Y>` is written unless the cookie already holds it (no write, so no
 *   re-render of the page that called this).
 * - `""` is an explicit clear (`?eventId=` or `?year=` left empty): the cookie is deleted if set.
 * - Any other value is ignored. A client calling this directly changes only its own cookie, and
 *   every read revalidates the selection again.
 */
export async function rememberEventSelection(value: string): Promise<void> {
  if (typeof value !== "string") return;
  const jar = await cookies();
  const current = jar.get(EVENT_CONTEXT_COOKIE)?.value;
  const secure = process.env.NODE_ENV === "production";

  if (value === "") {
    // Expire it with the attributes it was written with (path "/", host-only).
    if (current !== undefined) jar.set(EVENT_CONTEXT_COOKIE, "", eventContextCookieOptions(secure, 0));
    return;
  }

  const preference = parseEventContextPreference(value);
  if (!preference) return;
  const formatted = formatEventContextPreference(preference);
  if (current === formatted) return;
  jar.set(EVENT_CONTEXT_COOKIE, formatted, eventContextCookieOptions(secure));
}
