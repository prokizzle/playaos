/**
 * The member shell's selected event (ADR-132, playa-0i3qp.11.109). A layout cannot read the URL, so
 * the proxy resolves the selection for each `/member` request and forwards it as a request header:
 * `?eventId=` when the link carries one, else the event remembered in this host's own cookie.
 *
 * - A link's `?eventId=` must appear once and be a UUID. Anything else is an invalid selection,
 *   which the shell answers with 404: it never falls back to another event's pages.
 * - A link may also carry the event's `?year=` (once, four digits): an undated event without a legacy
 *   year mapping resolves only with it, so the year travels with the event into the header, the
 *   cookie and every shell read. A malformed year beside an `eventId` is invalid too.
 * - A link selection is remembered in the cookie only after the shell's read under it succeeds
 *   (`rememberEventSelection`), so later pages without the parameter stay on that event and a pair
 *   the API rejects is never kept (#2509 review). A `year` without an `eventId` does not select an
 *   event (playa-0i3qp.11.124).
 * - A malformed cookie is ignored: the shell then reads the configured camp year.
 */

/** This host's own cookie; the PlayaOS portal's `playaos-event-context` is not a public contract. */
export const EVENT_SELECTION_COOKIE = "wafflecamp-event-id";
/** Request header the proxy sets for server components; any client-sent value is overwritten. */
export const EVENT_SELECTION_HEADER = "x-wafflecamp-event-selection";

const INVALID = "invalid";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** About one season: a member returning after the burn starts from the configured year again. */
export const EVENT_SELECTION_MAX_AGE_SECONDS = 60 * 60 * 24 * 180;

/** How the remembered selection is stored: this host's own, unreadable from scripts. */
export function eventSelectionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: EVENT_SELECTION_MAX_AGE_SECONDS,
  };
}

const YEAR_PATTERN = /^\d{4}$/;
export const MIN_YEAR = 2000;
export const MAX_YEAR = 2100;

export type EventSelection =
  | { kind: "none" }
  | { kind: "event"; eventId: string; source: "link" | "cookie"; year?: number }
  | { kind: "invalid" };

export function isEventId(value: string | undefined): value is string {
  return value !== undefined && UUID_PATTERN.test(value);
}

function parseYear(value: string | undefined): number | undefined {
  if (value === undefined || !YEAR_PATTERN.test(value)) return undefined;
  const year = Number(value);
  return year >= MIN_YEAR && year <= MAX_YEAR ? year : undefined;
}

/** An event id with an optional year, as the cookie and the header carry them: `<id>` or `<id>:<year>`. */
export function parseEventRef(value: string | undefined): { eventId: string; year?: number } | undefined {
  const [eventId, rawYear, ...rest] = (value ?? "").split(":");
  if (rest.length > 0 || !isEventId(eventId)) return undefined;
  if (rawYear === undefined) return { eventId: eventId.toLowerCase() };
  const year = parseYear(rawYear);
  return year === undefined ? undefined : { eventId: eventId.toLowerCase(), year };
}

/** The cookie (and header) form of a selected event. */
export function formatEventRef(selection: { eventId: string; year?: number }): string {
  return selection.year === undefined ? selection.eventId : `${selection.eventId}:${selection.year}`;
}

/** The selection for one request: the link's `eventId` first, else the remembered cookie. */
export function selectEvent(searchParams: URLSearchParams, cookieValue: string | undefined): EventSelection {
  const linked = searchParams.getAll("eventId");
  if (linked.length > 0) {
    const [eventId] = linked;
    if (linked.length !== 1 || !isEventId(eventId)) return { kind: "invalid" };
    const years = searchParams.getAll("year");
    if (years.length === 0) return { kind: "event", eventId: eventId.toLowerCase(), source: "link" };
    const year = years.length === 1 ? parseYear(years[0]) : undefined;
    return year === undefined
      ? { kind: "invalid" }
      : { kind: "event", eventId: eventId.toLowerCase(), source: "link", year };
  }
  const remembered = parseEventRef(cookieValue);
  return remembered ? { kind: "event", ...remembered, source: "cookie" } : { kind: "none" };
}

/** The header value for a selection, or null when there is none to forward. */
export function encodeEventSelection(selection: EventSelection): string | null {
  if (selection.kind === "none") return null;
  if (selection.kind === "invalid") return INVALID;
  return `${selection.source}:${formatEventRef(selection)}`;
}

/** Read the proxy's header back. Anything it would not have written reads as no selection. */
export function decodeEventSelection(value: string | null): EventSelection {
  if (value === INVALID) return { kind: "invalid" };
  const separator = (value ?? "").indexOf(":");
  const source = (value ?? "").slice(0, separator);
  const ref = separator > 0 ? parseEventRef((value ?? "").slice(separator + 1)) : undefined;
  if ((source === "link" || source === "cookie") && ref) return { kind: "event", ...ref, source };
  return { kind: "none" };
}

/** The API scope a shell read or write sends: the selected event (with its link year), else none. */
export type EventSelectionScope = { eventId: string; year?: number };

/** The API scope for a selection: the selected event, else none (the configured camp year). */
export function eventSelectionScope(selection: EventSelection): EventSelectionScope | undefined {
  if (selection.kind !== "event") return undefined;
  return selection.year === undefined
    ? { eventId: selection.eventId }
    : { eventId: selection.eventId, year: selection.year };
}

/** One string per scope, so a shell and a page can compare what they rendered for. */
export function scopeKey(scope: EventSelectionScope | undefined): string {
  return scope ? formatEventRef(scope) : "configured-year";
}

/**
 * `href` pinned to a shell's rendered scope (#2509 review): an in-app member link from a shell rendered
 * for an event names that event, so the next request is for it whatever the cookie says meanwhile.
 * The configured camp year has no URL form, so its links stay bare; links outside /member are left alone.
 */
export function hrefInScope(href: string, scope: EventSelectionScope | undefined): string {
  if (!scope || !href.startsWith("/") || href.startsWith("//")) return href;
  // A placeholder origin only to parse the path: the result stays relative. The link's own query
  // and hash survive; the scope parameters are replaced, never repeated (#2509 review round 4).
  const url = new URL(href, "https://member.invalid");
  if (!(url.pathname === "/member" || url.pathname.startsWith("/member/"))) return href;
  url.searchParams.set("eventId", scope.eventId);
  if (scope.year === undefined) url.searchParams.delete("year");
  else url.searchParams.set("year", String(scope.year));
  return `${url.pathname}${url.search}${url.hash}`;
}
