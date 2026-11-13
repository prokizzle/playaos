import { headers } from "next/headers";
import { redirect } from "next/navigation";

import {
  INVALID_EVENT_ID_SENTINEL,
  parseSelectionYear,
  SELECTED_YEAR_HEADER,
  type UrlEventSelection,
  urlEventSelectionQuery,
} from "./event-context-cookie";

/** A member path without a query or fragment; the selection query is appended here. */
export type MemberRedirectPath = `/member/${string}`;

/**
 * The selection this request's URL carried (playa-0i3qp.11.124), rebuilt from the headers portal
 * middleware forwarded from `parseUrlEventSelection`: one event, one year, an explicit clear, or a
 * malformed one. A remembered preference is not a URL selection and reads as none, since the cookie
 * already carries it.
 */
export async function readForwardedUrlEventSelection(): Promise<UrlEventSelection> {
  const requestHeaders = await headers();
  if (requestHeaders.get("x-playaos-event-context-source") !== "url") return { kind: "none" };
  const eventId = requestHeaders.get("x-playaos-event-id");
  if (eventId) return eventId === INVALID_EVENT_ID_SENTINEL ? { kind: "invalid" } : { kind: "event", eventId };
  const year = parseSelectionYear(requestHeaders.get(SELECTED_YEAR_HEADER));
  return year === undefined ? { kind: "clear" } : { kind: "year", year };
}

/**
 * A member-to-member redirect target that keeps the link's selection. The member shell remembers
 * a selection only after rendering ready under it, so a redirect that dropped `?eventId=`/`?year=`
 * would lose it, and a dropped clear would bring the remembered selection back. A malformed
 * selection is dropped.
 */
export async function memberRedirectTarget(path: MemberRedirectPath): Promise<string> {
  return `${path}${urlEventSelectionQuery(await readForwardedUrlEventSelection())}`;
}

/** Redirect within /member/*, keeping the request's URL selection (see memberRedirectTarget). */
export async function redirectWithinMember(path: MemberRedirectPath): Promise<never> {
  redirect(await memberRedirectTarget(path));
}
