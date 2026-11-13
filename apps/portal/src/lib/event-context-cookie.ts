import { MAX_EVENT_SCOPE_YEAR, MIN_EVENT_SCOPE_YEAR } from "@playa-os/portal-data/org/event-scope-fields";

/**
 * The remembered navigation selection (ADR-132, playa-0i3qp.11.124), shared by the portal
 * middleware, the request readers and the member-side remember action. Dependency-free apart from
 * the year bounds, so middleware can import it.
 *
 * Cookie value: an event UUID, or `year:<Y>` for an explicit camp year.
 */
export const EVENT_CONTEXT_COOKIE = "playaos-event-context";
export const EVENT_ID_PATTERN = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

/** Forwarded by middleware on /member/* only, exclusive with `x-playaos-event-id`. */
export const SELECTED_YEAR_HEADER = "x-playaos-selected-year";

/**
 * Forwarded as `x-playaos-event-id` for a malformed or repeated selection, so downstream
 * authorization answers not-found. A UUID shape keeps the header a valid ByteString.
 */
export const INVALID_EVENT_ID_SENTINEL = "00000000-0000-0000-0000-000000000000";

const YEAR_PREFIX = "year:";
const YEAR_PATTERN = /^\d{4}$/;
const MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

export type EventContextPreference = { kind: "event"; eventId: string } | { kind: "year"; year: number };

/** A four-digit camp year inside the supported range, or undefined. Never trims. */
export function parseSelectionYear(raw: string | null | undefined): number | undefined {
  if (typeof raw !== "string" || !YEAR_PATTERN.test(raw)) return undefined;
  const year = Number(raw);
  return year >= MIN_EVENT_SCOPE_YEAR && year <= MAX_EVENT_SCOPE_YEAR ? year : undefined;
}

/** Parse a remembered cookie value; anything malformed reads as no preference. */
export function parseEventContextPreference(value: string | null | undefined): EventContextPreference | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith(YEAR_PREFIX)) {
    const year = parseSelectionYear(trimmed.slice(YEAR_PREFIX.length));
    return year === undefined ? undefined : { kind: "year", year };
  }
  return EVENT_ID_PATTERN.test(trimmed) ? { kind: "event", eventId: trimmed } : undefined;
}

export function formatEventContextPreference(preference: EventContextPreference): string {
  return preference.kind === "event" ? preference.eventId : `${YEAR_PREFIX}${preference.year}`;
}

/**
 * A request URL's event selection (ADR-132, playa-0i3qp.11.124), parsed once for middleware, the
 * signed-out return path and the /member root redirect:
 * - `event`: one well-formed `eventId`; it beats any `year`
 * - `year`: one valid `year`, only where a year is a selection (`allowYear`, i.e. /member/*)
 * - `clear`: one empty `eventId` or `year`
 * - `invalid`: a repeated `eventId` (or, with `allowYear`, `year`), or a malformed value
 * - `none`: no selection parameter
 * The count is checked before precedence, so `?eventId=A&eventId=B` is invalid, never A.
 */
export type UrlEventSelection =
  | { kind: "none" }
  | { kind: "clear" }
  | { kind: "event"; eventId: string }
  | { kind: "year"; year: number }
  | { kind: "invalid" };

export function parseUrlEventSelection(params: URLSearchParams, allowYear: boolean): UrlEventSelection {
  const eventIds = params.getAll("eventId");
  if (eventIds.length > 1) return { kind: "invalid" };
  const eventId = eventIds[0]?.trim();
  if (eventId) return EVENT_ID_PATTERN.test(eventId) ? { kind: "event", eventId } : { kind: "invalid" };
  if (allowYear && params.has("year")) {
    const years = params.getAll("year");
    if (years.length > 1) return { kind: "invalid" };
    if (years[0] === "") return { kind: "clear" };
    const year = parseSelectionYear(years[0]);
    return year === undefined ? { kind: "invalid" } : { kind: "year", year };
  }
  return eventIds.length === 1 ? { kind: "clear" } : { kind: "none" };
}

/** The query string that carries a parsed selection to another path; "" for none or invalid. */
export function urlEventSelectionQuery(selection: UrlEventSelection): string {
  switch (selection.kind) {
    case "event":
      return `?${new URLSearchParams({ eventId: selection.eventId })}`;
    case "year":
      return `?${new URLSearchParams({ year: String(selection.year) })}`;
    case "clear":
      return "?eventId=";
    default:
      return "";
  }
}

export function eventContextCookieOptions(secure: boolean, maxAge = MAX_AGE_SECONDS) {
  return { httpOnly: true, maxAge, path: "/", sameSite: "lax" as const, secure };
}
