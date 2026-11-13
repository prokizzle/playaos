import { NextResponse } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { type EventAccessActor, type EventAccessOperation, resolveEventContextSelection } from "@playa-os/portal-auth";
import { loadEventComparisonYear } from "@playa-os/portal-data/members/event-requirement-status";
import { MAX_EVENT_SCOPE_YEAR, MIN_EVENT_SCOPE_YEAR, resolveEventScope } from "@playa-os/portal-data/org/event-scope";
import {
  planYearEvent,
  YEAR_EVENT_ARCHIVED,
  YEAR_EVENT_OTHER_YEAR,
} from "@playa-os/portal-data/settings/camp-year-event-sync";
import { getActiveYear } from "@playa-os/portal-data/settings/camp-year-lifecycle-reads";
import { EventReadOnlyError, ForbiddenError } from "@playa-os/portal-infra/errors";

import { type RenderedScopeAccess, readRequestEventSelection } from "./request-event-context";

type ResolvedEvent = NonNullable<Awaited<ReturnType<typeof resolveEventContextSelection>>>;

/** An event a year-only request could mean, safe to show the actor who asked. */
export interface EventScopeCandidate {
  id: string;
  name: string;
  slug: string;
  startDate: string | null;
  endDate: string | null;
}

/**
 * The scope a portal page, Server Action or /api route reads and writes (ADR-132).
 *
 * - `event`: the selected or single matching event; `year` is its legacy camp-year provenance,
 *   else its start year.
 * - `annual`: no event exists for the configured active year; keep the year-scoped path.
 * - `event_required`: the configured year matches several events (or only events the actor cannot
 *   use, or only an event whose camp year is another year); the actor must choose. Never pick one.
 * - `year_required`: there is no year to scope by — no active camp year is configured, the
 *   configured one is out of range, or the selected event has neither a start date nor a legacy
 *   mapping.
 * - `event_not_found`: an explicit `?eventId=` is foreign, unknown or unusable by this actor.
 *   Pages call `notFound()`; /api routes return it through apiEventScopeError as a JSON 404.
 */
/**
 * Why no year could be resolved: the org has no active camp year, its active camp year is outside
 * the supported range, or the selected event is undated and unmapped.
 */
export type YearRequiredReason = "no_active_year" | "invalid_active_year" | "undated_event";

export type RequestEventScope =
  | { kind: "event"; event: ResolvedEvent; year: number }
  | { kind: "annual"; year: number }
  | { kind: "event_required"; year: number; candidates: EventScopeCandidate[] }
  | { kind: "year_required"; reason: YearRequiredReason }
  | { kind: "event_not_found" };

/**
 * The member shell's extra case (playa-0i3qp.11.124): the URL named camp year `year`, which is not
 * the configured camp year. Nothing is read under it and nothing is remembered.
 */
export interface YearNotCurrentScope {
  kind: "year_not_current";
  year: number;
  configuredYear: number;
}

/** What getMemberRequestEventScope returns: every RequestEventScope, plus a link to another year. */
export type MemberRequestEventScope = RequestEventScope | YearNotCurrentScope;

/** A scope a page can render a form for, and so bind into a Server Action. */
export type RenderableEventScope = Extract<RequestEventScope, { kind: "event" | "annual" }>;

export interface RequestEventScopeOptions {
  /** Narrow which accessible events count, e.g. members may only use published events. */
  allowEvent?: (event: ResolvedEvent) => boolean;
  /**
   * Resolve only the configured camp year, ignoring any URL or remembered event selection. For a
   * write whose scope comes from the record it changes (an annual application), not from whatever
   * event another tab last selected.
   */
  ignoreSelection?: boolean;
}

export interface RenderedEventScopeOptions extends RequestEventScopeOptions {
  /** Default `"write"`. Pass `"read"` only from an action that never writes the scope. */
  access?: RenderedScopeAccess;
}

const ANNUAL_TOKEN_PREFIX = "annual:";

const YEAR_REQUIRED_MESSAGES: Record<YearRequiredReason, string> = {
  no_active_year: "Specify eventId: no camp year is configured for this request",
  invalid_active_year: "Specify eventId: the active camp year is outside the supported range",
  undated_event: "The selected event has no dates or legacy camp year; set its dates before using it",
};

/** Resolve an event the actor may use for this operation, or undefined. */
async function accessibleEvent(
  actor: EventAccessActor,
  eventId: string,
  operation: EventAccessOperation,
  options: RequestEventScopeOptions,
) {
  const event = await resolveEventContextSelection(actor, { eventId, source: "url" }, operation);
  if (!event || (options.allowEvent && !options.allowEvent(event))) return undefined;
  return event;
}

async function eventScope(orgId: string, event: ResolvedEvent): Promise<RequestEventScope> {
  const year = await loadEventComparisonYear(orgId, event.id, event.startDate);
  if (year === null) return { kind: "year_required", reason: "undated_event" };
  return { kind: "event", event, year };
}

/**
 * The org's configured camp year, or null when none is configured. The portal's one default-year
 * source (ADR-132): getRequestEventScope uses it, and so do routes that need the year before an
 * explicit event is checked against it. Never the server clock.
 */
export async function configuredCampYear(orgId: string): Promise<number | null> {
  const active = await getActiveYear(orgId);
  return active?.year ?? null;
}

/**
 * Resolve the request's event scope. A selected event (URL or revalidated preference) wins; an
 * explicit URL event the actor cannot use is `event_not_found`, never a fallback. Without one, the org's configured active camp year goes through
 * the shared ADR-132 rule: one candidate is that event, none is the annual path, several require a
 * choice. The server clock is never consulted.
 *
 * A year selection (/member/* only, playa-0i3qp.11.124) resolves as the configured year when it
 * names that year. One naming another year reads as no selection here; only the member layout
 * (getMemberRequestEventScope) reports it, and it renders no page content under it.
 */
export async function getRequestEventScope(
  actor: EventAccessActor,
  operation: EventAccessOperation,
  options: RequestEventScopeOptions = {},
): Promise<RequestEventScope> {
  const scope = await resolveRequestEventScope(actor, operation, options, false);
  // reportYearNotCurrent is false, so that variant cannot come back.
  if (scope.kind === "year_not_current") throw new Error("Unexpected year_not_current scope");
  return scope;
}

/**
 * getRequestEventScope for the member shell and the pages that route by it (bike-interest): a URL
 * year Y that is not the configured year C is `year_not_current`, so the member sees a notice
 * instead of year C's content under a link for Y. A remembered `year:<Y>` with Y ≠ C reads as none.
 */
export async function getMemberRequestEventScope(
  actor: EventAccessActor,
  operation: EventAccessOperation,
  options: RequestEventScopeOptions = {},
): Promise<MemberRequestEventScope> {
  return resolveRequestEventScope(actor, operation, options, true);
}

async function resolveRequestEventScope(
  actor: EventAccessActor,
  operation: EventAccessOperation,
  options: RequestEventScopeOptions,
  reportYearNotCurrent: boolean,
): Promise<MemberRequestEventScope> {
  const selection = options.ignoreSelection ? undefined : await readRequestEventSelection(actor, operation, options);
  if (selection?.status === "not_found") return { kind: "event_not_found" };
  if (selection?.status === "selected") return eventScope(actor.orgId, selection.event);

  const year = await configuredCampYear(actor.orgId);
  if (year === null) return { kind: "year_required", reason: "no_active_year" };
  if (reportYearNotCurrent && selection?.status === "year" && selection.source === "url" && selection.year !== year) {
    return { kind: "year_not_current", year: selection.year, configuredYear: year };
  }
  return resolveYearScope(actor, year, operation, options);
}

/**
 * The scope of a named camp year that a lifecycle transition targets, such as the planning year
 * (playa-0i3qp.11.2.65). It follows {@link planYearEvent}, the read-only form of the rule
 * activation links by, so readiness is checked on the event activation will use. The navigation's
 * selected event plays no part.
 *
 * - The year has no event yet: `annual` (activation mints the event; its tiers are annual rows).
 * - The lifecycle cannot pick one (several events, archived, another year's provenance):
 *   `year_event_unresolved` with the lifecycle's blocker. Nothing is substituted.
 * - The target event's comparison year is not `year`: `year_event_unresolved` too, never an event
 *   from another year.
 * - An event the actor cannot use: `event_required` with no candidates, as for the active year.
 */
export type YearEventScope =
  | Exclude<RequestEventScope, { kind: "event_not_found" }>
  | { kind: "year_event_unresolved"; year: number; blocker: string };

export async function getYearEventScope(
  actor: EventAccessActor,
  operation: EventAccessOperation,
  year: number,
): Promise<YearEventScope> {
  const plan = await planYearEvent(dbAdmin, actor.orgId, year);
  if (plan.link === "mint") return { kind: "annual", year };
  if (plan.eventId === null) return { kind: "year_event_unresolved", year, blocker: plan.blocker };
  const event = await accessibleEvent(actor, plan.eventId, operation, {});
  if (!event) return { kind: "event_required", year, candidates: [] };
  // An archived target is read-only and activation refuses it, so the year has no usable event.
  if (event.status === "archived") return { kind: "year_event_unresolved", year, blocker: YEAR_EVENT_ARCHIVED };
  const scope = await eventScope(actor.orgId, event);
  if (scope.kind === "event" && scope.year !== year) {
    return { kind: "year_event_unresolved", year, blocker: YEAR_EVENT_OTHER_YEAR };
  }
  return scope as YearEventScope;
}

/**
 * Whether camp year `year` has an event a member could sign up for: published, with `year` as its
 * camp year (legacy mapping first, then start year). The member shell points a member with no event
 * this year at /member/events only then (playa-0i3qp.11.124). A year whose only events are drafts,
 * archived or another camp year's has nothing to join.
 */
export async function yearHasJoinableEvent(orgId: string, year: number): Promise<boolean> {
  const resolution = await resolveEventScope({ orgId, year });
  const yearEvents =
    resolution.status === "event"
      ? [resolution.event]
      : resolution.status === "event_required"
        ? resolution.candidates
        : [];
  const published = yearEvents.filter((event) => event.status === "published");
  const campYears = await Promise.all(
    published.map((event) => loadEventComparisonYear(orgId, event.id, event.startDate)),
  );
  return campYears.includes(year);
}

/** The ADR-132 year rule for a year with no usable selected event. */
async function resolveYearScope(
  actor: EventAccessActor,
  year: number,
  operation: EventAccessOperation,
  options: RequestEventScopeOptions,
): Promise<RequestEventScope> {
  const resolution = await resolveEventScope({ orgId: actor.orgId, year });
  switch (resolution.status) {
    case "annual":
      return { kind: "annual", year: resolution.year };
    case "event": {
      const event = await accessibleEvent(actor, resolution.event.id, operation, options);
      // The year belongs to an event this actor cannot use: do not fall back to annual rows.
      if (!event) return { kind: "event_required", year, candidates: [] };
      const scope = await eventScope(actor.orgId, event);
      // An event that starts in this year but belongs to another camp year (its legacy provenance)
      // is not this year's event: block rather than substitute it (playa-0i3qp.11.2.67, as
      // getYearEventScope does). An explicit selection never reaches this path.
      if (scope.kind === "event" && scope.year !== year) return { kind: "event_required", year, candidates: [] };
      return scope;
    }
    case "event_required": {
      // Disclose only candidates the actor could actually choose.
      const accessible = await Promise.all(
        resolution.candidates.map((candidate) => accessibleEvent(actor, candidate.id, operation, options)),
      );
      const candidates = accessible
        .filter((event): event is ResolvedEvent => event !== undefined)
        .map(({ id, name, slug, startDate, endDate }) => ({ id, name, slug, startDate, endDate }));
      return { kind: "event_required", year: resolution.year, candidates };
    }
    case "invalid_year":
      // A misconfigured camp_years row is an actionable config problem, not a 500.
      return { kind: "year_required", reason: "invalid_active_year" };
    default:
      // No eventId was sent, so the event-lookup statuses cannot come back.
      throw new Error(`Unexpected event scope resolution: ${resolution.status}`);
  }
}

/** The token a page binds into a Server Action for the scope it rendered: an event ID or `annual:<year>`. */
export function eventScopeToken(scope: RenderableEventScope): string {
  return scope.kind === "event" ? scope.event.id : `${ANNUAL_TOKEN_PREFIX}${scope.year}`;
}

function parseAnnualYear(token: string): number | undefined {
  const raw = token.slice(ANNUAL_TOKEN_PREFIX.length);
  if (!/^\d{4}$/.test(raw)) return undefined;
  const year = Number(raw);
  return year >= MIN_EVENT_SCOPE_YEAR && year <= MAX_EVENT_SCOPE_YEAR ? year : undefined;
}

/**
 * Re-authorize the scope a form was rendered for. Server Actions must not reread the event
 * preference cookie: another tab may have switched events since render. The token is
 * client-supplied, so an event gets the same tenant, lifecycle and participation check as the
 * request context. An annual year must still be the org's configured active camp year (the only
 * year getRequestEventScope renders as annual) and must still have no event (one created since
 * render would otherwise receive year-scoped writes). Anything else throws ForbiddenError.
 *
 * `access` defaults to `"write"`: an archived event the actor can otherwise use is read-only and
 * throws EventReadOnlyError (ADR-132). `"read"` returns it as before. The annual path has no event
 * status and is unaffected.
 */
export async function resolveRenderedEventScope(
  actor: EventAccessActor,
  token: unknown,
  operation: EventAccessOperation,
  options: RenderedEventScopeOptions = {},
): Promise<RenderableEventScope> {
  if (typeof token !== "string" || token.length === 0) throw new ForbiddenError("Missing event scope");

  if (token.startsWith(ANNUAL_TOKEN_PREFIX)) {
    const year = parseAnnualYear(token);
    if (year === undefined) throw new ForbiddenError("Invalid event scope");
    if ((await configuredCampYear(actor.orgId)) !== year) throw new ForbiddenError("Event scope is no longer current");
    const resolution = await resolveEventScope({ orgId: actor.orgId, year });
    if (resolution.status !== "annual") throw new ForbiddenError("Choose an event for this year");
    return { kind: "annual", year };
  }

  const event = await accessibleEvent(actor, token, operation, options);
  if (!event) throw new ForbiddenError("Event is not available");
  if ((options.access ?? "write") === "write" && event.status === "archived") throw new EventReadOnlyError();
  const scope = await eventScope(actor.orgId, event);
  if (scope.kind !== "event") throw new ForbiddenError("Event has no camp year");
  return scope;
}

/**
 * Map a scope an /api route cannot serve to its error response, or null when the route may
 * proceed. Bodies match services/api: 409 EVENT_REQUIRED lists the candidates so a client can
 * retry with `?eventId=` (portal middleware forwards it as the selected event).
 */
export function apiEventScopeError(scope: RequestEventScope): NextResponse | null {
  switch (scope.kind) {
    case "event":
    case "annual":
      return null;
    case "event_required":
      return NextResponse.json(
        {
          error:
            scope.candidates.length > 0
              ? `Year ${scope.year} does not identify one event; specify eventId`
              : `Year ${scope.year} has no event available to you; ask a camp organizer`,
          code: "EVENT_REQUIRED",
          details: { year: scope.year, candidates: scope.candidates },
        },
        { status: 409 },
      );
    case "year_required":
      return NextResponse.json(
        {
          error: YEAR_REQUIRED_MESSAGES[scope.reason],
          code: "VALIDATION",
          details: { reason: scope.reason },
        },
        { status: 400 },
      );
    case "event_not_found":
      return NextResponse.json({ error: "Event not found", code: "NOT_FOUND" }, { status: 404 });
  }
}
