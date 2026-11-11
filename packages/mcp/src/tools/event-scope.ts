/**
 * Event scope for org-key MCP tools (ADR-132).
 *
 * A tool that reads or writes event-scoped data takes `eventId` and keeps taking the legacy
 * `year`. The rule is `resolveEventScope` in `@playa-os/portal-data/org/event-scope`, the same one
 * `/api/v1` uses; this module only maps its outcomes to MCP errors that carry the REST error codes:
 *
 * - foreign or unknown eventId -> NOT_FOUND (REST 404)
 * - year that disagrees with eventId, out-of-range year, or no scope where one is required -> VALIDATION (REST 400)
 * - year-only request that matches several events -> EVENT_REQUIRED with the candidates (REST 409)
 * - with `access: "write"`, an archived event -> EVENT_READ_ONLY (REST 403, ADR-128/132)
 *
 * A year with no event is the annual path, unchanged. Nothing here reads the server clock.
 */

import { isAdminRole } from "@playa-os/shared/types";
import { z } from "zod";

const YEAR_DESCRIPTION =
  "Legacy camp year (2000-2100). Accepted when it matches at most one event; when it matches several, the tool fails with EVENT_REQUIRED and lists the candidate events.";
const EVENT_ID_DESCRIPTION =
  "Canonical event ID (see `events` from playaos_get_org). Takes precedence over year; when both are sent they must agree.";

/**
 * Input fields for an event-scoped tool. Spread into the tool's `inputSchema`. The year bounds are
 * deliberately not in the schema: an out-of-range year must reach the shared resolver so the caller
 * gets the `{ error, code: "VALIDATION", details }` envelope instead of the SDK's schema error.
 */
export const eventScopeInput = {
  year: z.number().int().optional().describe(YEAR_DESCRIPTION),
  eventId: z.string().uuid().optional().describe(EVENT_ID_DESCRIPTION),
};

const YEAR_KEYED_YEAR_DESCRIPTION =
  "Camp year (2000-2100). Read directly, even when several events share it (this data is keyed by year, not by event).";

/**
 * Input fields for a tool whose data is keyed only by camp year (`resolveYearKeyedToolScope`). Same
 * fields as `eventScopeInput`, but the year description does not promise EVENT_REQUIRED: a year
 * shared by several events is accepted here.
 */
export const yearKeyedScopeInput = {
  year: z.number().int().optional().describe(YEAR_KEYED_YEAR_DESCRIPTION),
  eventId: eventScopeInput.eventId,
};

export interface EventScopeParams {
  year?: number;
  eventId?: string;
}

export interface ScopedEvent {
  id: string;
  name: string;
  slug: string;
  startDate: string | null;
}

/**
 * Which events the caller may see (ADR-132: "A caller decides which candidates it may disclose").
 * Org-key tools see every event. Account tools acting as a member pass `memberEventVisibility`.
 */
export interface EventScopeOptions {
  isEventVisible?: (event: { status: string }) => boolean;
  /**
   * `"write"` for a tool that writes to the resolved event (ADR-128/132: archived events are
   * read-only). Default `"read"`: reads of an archived event are unaffected.
   */
  access?: "read" | "write";
}

/** Same text as portal-infra `EventReadOnlyError.MESSAGE` and the `/api/v1` 403 EVENT_READ_ONLY body. */
export const EVENT_READ_ONLY_MESSAGE = "This event is archived and read-only";

/**
 * Visibility for a tool acting as a signed-in member (`assertEventAccess` in portal-auth): drafts
 * are admin-only, so a non-admin never sees a draft event's id, name or slug.
 */
export function memberEventVisibility(role: string | null): EventScopeOptions {
  if (isAdminRole(role)) return {};
  return { isEventVisible: (event) => event.status !== "draft" };
}

export type ToolEventScope = { kind: "event"; event: ScopedEvent } | { kind: "annual"; year: number };

export type YearedToolEventScope =
  | { kind: "event"; event: ScopedEvent; year: number }
  | { kind: "annual"; year: number };

export type EventScopeErrorCode = "NOT_FOUND" | "VALIDATION" | "EVENT_REQUIRED" | "EVENT_READ_ONLY";

export interface EventCandidate {
  id: string;
  name: string;
  slug: string;
  startDate: string | null;
  endDate: string | null;
}

/**
 * A scope the tool cannot serve. `safeHandler` returns it to the client as JSON
 * (`{ error, code, details }`), the same envelope `/api/v1` sends, so an agent can retry with
 * one of the listed `eventId`s.
 */
export class EventScopeError extends Error {
  constructor(
    message: string,
    public readonly code: EventScopeErrorCode,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "EventScopeError";
  }

  toJSON(): { error: string; code: EventScopeErrorCode; details?: Record<string, unknown> } {
    return this.details
      ? { error: this.message, code: this.code, details: this.details }
      : { error: this.message, code: this.code };
  }
}

function invalidYearError(min: number, max: number): EventScopeError {
  return new EventScopeError(`Year must be between ${min} and ${max}`, "VALIDATION", {
    fields: { year: "Out of range" },
  });
}

/**
 * Resolve a tool call's event scope or throw `EventScopeError`. Neither param is a VALIDATION
 * error; a tool with an organization-wide default checks for that before calling this.
 *
 * With `access: "write"` the archived-event rule runs here (the same rule as portal-data
 * `assertEventScopeWritable`, which `/api/v1` applies), after the visibility check so a hidden
 * draft stays NOT_FOUND:
 * an archived event is EVENT_READ_ONLY with its id, and an ambiguous year drops archived
 * candidates (EVENT_READ_ONLY when none is left). The shared resolver is called in read mode and
 * the rule is applied locally so the refusal reaches the agent as this module's JSON envelope.
 * A fast-fail only: it takes no lock.
 */
export async function resolveToolEventScope(
  orgId: string,
  params: EventScopeParams,
  options: EventScopeOptions = {},
): Promise<ToolEventScope> {
  const visible = options.isEventVisible ?? (() => true);
  const writing = options.access === "write";
  // Lazy import: keeps `@playa-os/portal-data` off the module-load path (external in the bundle,
  // provided by the host), the same as the other portal-data imports in this package.
  const { resolveEventScope, MIN_EVENT_SCOPE_YEAR, MAX_EVENT_SCOPE_YEAR } = await import(
    "@playa-os/portal-data/org/event-scope"
  );
  const resolution = await resolveEventScope({ orgId, year: params.year, eventId: params.eventId });
  switch (resolution.status) {
    case "event": {
      if (!visible(resolution.event)) {
        // Same answer as a foreign event: a hidden event is not disclosed, and a year that only
        // matches a hidden event is not silently moved to another one.
        throw params.eventId !== undefined
          ? new EventScopeError(`Event not found: ${params.eventId}`, "NOT_FOUND")
          : new EventScopeError(`No event found for year ${params.year}`, "NOT_FOUND");
      }
      const { id, name, slug, startDate } = resolution.event;
      if (writing && resolution.event.status === "archived") {
        throw new EventScopeError(EVENT_READ_ONLY_MESSAGE, "EVENT_READ_ONLY", { eventId: id });
      }
      return { kind: "event", event: { id, name, slug, startDate } };
    }
    case "annual":
      return { kind: "annual", year: resolution.year };
    case "event_not_found":
      throw new EventScopeError(`Event not found: ${resolution.eventId}`, "NOT_FOUND");
    case "year_mismatch":
      // A hidden event must not be confirmed by a VALIDATION answer: look it up without the year
      // (only on this error path, and only when the caller filters events) and hide it as NOT_FOUND.
      if (options.isEventVisible) {
        const unyeared = await resolveEventScope({ orgId, eventId: resolution.eventId });
        if (unyeared.status !== "event" || !visible(unyeared.event)) {
          throw new EventScopeError(`Event not found: ${resolution.eventId}`, "NOT_FOUND");
        }
      }
      throw new EventScopeError(
        `Event ${resolution.eventId} does not belong to year ${resolution.year}`,
        "VALIDATION",
        {
          fields: { year: "Does not match eventId" },
        },
      );
    case "invalid_year":
      throw invalidYearError(MIN_EVENT_SCOPE_YEAR, MAX_EVENT_SCOPE_YEAR);
    case "scope_required":
      throw new EventScopeError("Specify eventId or year", "VALIDATION", {
        fields: { eventId: "Required when year is absent", year: "Required when eventId is absent" },
      });
    case "event_required": {
      const visibleCandidates = resolution.candidates.filter(visible);
      if (visibleCandidates.length === 0) {
        throw new EventScopeError(`No event found for year ${resolution.year}`, "NOT_FOUND");
      }
      // A write cannot target an archived event, so it is not offered as a candidate.
      const offered = writing
        ? visibleCandidates.filter((candidate) => candidate.status !== "archived")
        : visibleCandidates;
      if (offered.length === 0) throw new EventScopeError(EVENT_READ_ONLY_MESSAGE, "EVENT_READ_ONLY");
      const candidates: EventCandidate[] = offered.map(({ id, name, slug, startDate, endDate }) => ({
        id,
        name,
        slug,
        startDate,
        endDate,
      }));
      // Still EVENT_REQUIRED when hiding (or dropping archived events) leaves one candidate: never
      // pick an event for the caller. The message then does not claim several events, so hidden
      // ones are not disclosed.
      const message =
        offered.length === resolution.candidates.length
          ? `Year ${resolution.year} matches more than one event; specify eventId`
          : `Year ${resolution.year} needs an eventId; specify one of the listed events`;
      throw new EventScopeError(message, "EVENT_REQUIRED", { year: resolution.year, candidates });
    }
    default: {
      const unexpected: never = resolution;
      throw new Error(`Unexpected event scope resolution: ${JSON.stringify(unexpected)}`);
    }
  }
}

/**
 * Like `resolveToolEventScope`, for a tool whose call with neither param is its documented
 * organization-wide read (every year, every event): returns undefined instead of an error.
 */
export async function resolveOptionalToolEventScope(
  orgId: string,
  params: EventScopeParams,
  options: EventScopeOptions = {},
): Promise<ToolEventScope | undefined> {
  if (params.year === undefined && params.eventId === undefined) return undefined;
  return resolveToolEventScope(orgId, params, options);
}

/**
 * Resolve a scope for display, without failing: undefined when the call cannot name one event
 * (ambiguous year, unknown event, mismatch). Used where a missing answer is valid, such as
 * `activeEventId` on playaos_get_org.
 */
export async function tryResolveToolEventScope(
  orgId: string,
  params: EventScopeParams,
): Promise<ToolEventScope | undefined> {
  try {
    return await resolveToolEventScope(orgId, params);
  } catch (err) {
    if (err instanceof EventScopeError) return undefined;
    throw err;
  }
}

/**
 * The org's configured active camp year, or null when none is configured. Never the server clock
 * (ADR-128, ADR-132). The MCP's single read of the configured-year default: a tool whose unscoped
 * call has its own no-year answer calls this; every other tool goes through the resolvers below.
 */
export async function configuredCampYear(orgId: string): Promise<number | null> {
  const { getActiveYear } = await import("@playa-os/portal-data/settings/camp-year-lifecycle-reads");
  return (await getActiveYear(orgId))?.year ?? null;
}

/** The org's configured active camp year, never the server clock (ADR-128, ADR-132). */
async function requireConfiguredCampYear(orgId: string): Promise<number> {
  const year = await configuredCampYear(orgId);
  if (year === null) {
    throw new EventScopeError("Specify eventId or year: no active camp year is configured", "VALIDATION", {
      fields: { eventId: "Required when no camp year is active", year: "Required when no camp year is active" },
    });
  }
  return year;
}

/** The event's camp year: legacy camp-year provenance first, else its start year (ADR-132). */
async function eventCampYear(orgId: string, event: ScopedEvent): Promise<number | null> {
  const { getEventCampYear } = await import("@playa-os/portal-data/org/event-scope");
  return getEventCampYear(orgId, event);
}

/**
 * Resolve a scope that must also carry a camp year, for year-keyed data (documents, shelters,
 * packing). On the event path the year is the requested one, else the event's camp year (legacy
 * camp-year provenance, then start year); an event with neither and no explicit year is a
 * VALIDATION error. With `defaultToActiveYear`, a
 * call with neither param uses the configured active camp year and then resolves like any
 * year-only call; without it, neither param is a VALIDATION error.
 */
export async function resolveYearedToolEventScope(
  orgId: string,
  params: EventScopeParams,
  options: EventScopeOptions & { defaultToActiveYear?: boolean } = {},
): Promise<YearedToolEventScope> {
  const useActiveYear = options.defaultToActiveYear === true && params.year === undefined && !params.eventId;
  const year = useActiveYear ? await requireConfiguredCampYear(orgId) : params.year;
  const scope = await resolveToolEventScope(orgId, { year, eventId: params.eventId }, options);
  if (scope.kind === "annual") return scope;
  const eventYear = year ?? (await eventCampYear(orgId, scope.event));
  if (eventYear === null) {
    throw new EventScopeError("This event has no start date or camp year. Specify year as well", "VALIDATION", {
      fields: { year: "Required for an event with no start date or camp year" },
    });
  }
  return { kind: "event", event: scope.event, year: eventYear };
}

/**
 * Scope for data keyed only by camp year (packing, bins; ADR-132 lists personal packing as
 * annual-only). An eventId selects its event's year, with the same not-found, mismatch and
 * visibility rules as everywhere else. A year, or neither param (the configured active camp year,
 * never the clock), reads that year directly: several events sharing the year cannot change a
 * year-keyed read, so it is not rejected with EVENT_REQUIRED and no event is disclosed.
 */
export async function resolveYearKeyedToolScope(
  orgId: string,
  params: EventScopeParams,
  options: EventScopeOptions = {},
): Promise<YearedToolEventScope> {
  if (params.eventId !== undefined) return resolveYearedToolEventScope(orgId, params, options);
  const year = params.year ?? (await requireConfiguredCampYear(orgId));
  // The bounds come from the shared resolver module so MCP and `/api/v1` cannot drift.
  const { MIN_EVENT_SCOPE_YEAR, MAX_EVENT_SCOPE_YEAR } = await import("@playa-os/portal-data/org/event-scope");
  if (!(Number.isInteger(year) && year >= MIN_EVENT_SCOPE_YEAR && year <= MAX_EVENT_SCOPE_YEAR)) {
    throw invalidYearError(MIN_EVENT_SCOPE_YEAR, MAX_EVENT_SCOPE_YEAR);
  }
  return { kind: "annual", year };
}

/**
 * Query filter for a resolved (optional) scope: the event id on the event path; on the annual path
 * the year and only the year-scoped (`event_id IS NULL`) rows (ADR-132 rule 2), so an undated,
 * unmapped event's rows that carry the same year do not leak into the annual result. No scope is
 * the organization-wide read: no filter.
 */
export function scopeQueryFilter(scope: ToolEventScope | undefined): {
  eventId?: string;
  year?: number;
  annualOnly?: boolean;
} {
  if (!scope) return {};
  return scope.kind === "event" ? { eventId: scope.event.id } : { year: scope.year, annualOnly: true };
}

/**
 * Shelter scoping rule (ADR-132), shared by playaos_list_shelters and playaos_create_shelter so the
 * read and write sides cannot drift. The shelter owner, admin and fee paths (`getShelterById`,
 * `updateShelterById`, `listAdminShelters`, portal-data `applyAdminShelterOperation`) still act only
 * on annual (`event_id IS NULL`) rows, so a year-only call stays on that year's annual rows even when
 * the year resolves to one event; writing an event row there would orphan it from every edit path.
 * The year has already gone through the shared resolver, so an out-of-range or ambiguous year has
 * failed the same way as everywhere else. Only an explicit eventId acts on event shelters.
 */
export function shelterToolScope<S extends ToolEventScope | YearedToolEventScope>(
  scope: S,
  params: EventScopeParams,
): S | { kind: "annual"; year: number } {
  if (scope.kind !== "event" || params.eventId !== undefined) return scope;
  const year = "year" in scope ? scope.year : params.year;
  // Unreachable: an event resolved without an eventId was resolved from a year.
  if (year === undefined) return scope;
  return { kind: "annual", year };
}

/** Compact scope label returned alongside tool results so an agent can see which data it got. */
export function describeScope(scope: ToolEventScope | YearedToolEventScope) {
  if (scope.kind === "annual") return { kind: "annual" as const, year: scope.year, eventId: null };
  return {
    kind: "event" as const,
    eventId: scope.event.id,
    eventName: scope.event.name,
    eventSlug: scope.event.slug,
    ...("year" in scope ? { year: scope.year } : {}),
  };
}
