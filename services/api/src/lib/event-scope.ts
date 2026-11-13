/**
 * Event scope for /api/v1 and /api/embed/v1 (ADR-132).
 *
 * A route that reads or writes event-scoped data accepts `eventId`, and keeps accepting the legacy
 * `year`. The rule itself lives in `@playa-os/portal-data` so MCP tools apply the same one; this
 * module maps its outcomes to API errors and OpenAPI schemas.
 *
 * Usage in a route handler:
 *   const scope = await resolveRequestEventScope(orgId, c.req.valid("query"));
 *   if (scope.kind === "event") listForEvent(orgId, scope.event.id); else listForYear(orgId, scope.year);
 */

import { z } from "@hono/zod-openapi";
import {
  getEventCampYear,
  MAX_EVENT_SCOPE_YEAR,
  MIN_EVENT_SCOPE_YEAR,
  resolveEventScope,
} from "@playa-os/portal-data/org/event-scope";
import { assertEventScopeWritable, type EventScopeAccess } from "@playa-os/portal-data/org/event-scope-write";
import { getActiveYear } from "@playa-os/portal-data/settings/camp-year-lifecycle-reads";

import { EventRequiredError, NotFoundError, ValidationError } from "./errors";

const yearDescription =
  "Legacy camp year. Accepted when it matches at most one event; when it matches several, the request fails with EVENT_REQUIRED.";
const eventIdDescription = "Canonical event ID. Takes precedence over year; when both are sent they must agree.";

/** Query params for an event-scoped read. Spread into the route's query object. */
export const eventScopeQuery = {
  year: z.coerce
    .number()
    .int()
    .min(MIN_EVENT_SCOPE_YEAR)
    .max(MAX_EVENT_SCOPE_YEAR)
    .optional()
    .openapi({ description: yearDescription }),
  eventId: z.string().uuid().optional().openapi({ description: eventIdDescription }),
};

/** JSON body fields for an event-scoped write. Spread into the route's body object. */
export const eventScopeBody = {
  year: z
    .number()
    .int()
    .min(MIN_EVENT_SCOPE_YEAR)
    .max(MAX_EVENT_SCOPE_YEAR)
    .optional()
    .openapi({ description: yearDescription }),
  eventId: z.string().uuid().optional().openapi({ description: eventIdDescription }),
};

const EventCandidateSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string(),
    slug: z.string(),
    startDate: z.string().date().nullable(),
    endDate: z.string().date().nullable(),
  })
  .openapi("EventCandidate");

/** The event a scoped read answered for, or null on the annual path. */
export const eventIdField = z
  .string()
  .uuid()
  .nullable()
  .openapi({ description: "The event read, or null on the annual path" });

/** 409 body when a year-only request matches more than one event. */
export const EventRequiredErrorSchema = z
  .object({
    error: z.string(),
    code: z.literal("EVENT_REQUIRED"),
    details: z.object({ year: z.number().int(), candidates: z.array(EventCandidateSchema) }),
  })
  .openapi("EventRequiredError");

/** 403 body when a write targets an archived event (ADR-128/132). */
export const EventReadOnlyErrorSchema = z
  .object({
    error: z.string(),
    code: z.literal("EVENT_READ_ONLY"),
    details: z.object({ eventId: z.string().uuid() }).optional(),
  })
  .openapi("EventReadOnlyError");

/**
 * 403 entry for an event-scoped write that already answers 403 for its own refusals: the body is
 * either that route's error or EVENT_READ_ONLY.
 */
export function eventReadOnlyOrForbidden403<T extends z.ZodTypeAny>(forbiddenSchema: T, forbiddenDescription: string) {
  return {
    content: { "application/json": { schema: z.union([EventReadOnlyErrorSchema, forbiddenSchema]) } },
    description: `${forbiddenDescription}; or the event is archived and read-only (EVENT_READ_ONLY)`,
  };
}

/** Response entry for routes that accept an event scope. */
export const eventRequired409 = {
  content: { "application/json": { schema: EventRequiredErrorSchema } },
  description: "The year matches more than one event; resend with eventId",
};

/**
 * 409 entry for an event-scoped route that already answers 409 for its own conflicts: the body is
 * either that route's error or EVENT_REQUIRED.
 */
export function eventRequiredOrConflict409<T extends z.ZodTypeAny>(conflictSchema: T, conflictDescription: string) {
  return {
    content: { "application/json": { schema: z.union([EventRequiredErrorSchema, conflictSchema]) } },
    description: `${conflictDescription}; or the year matches more than one event (EVENT_REQUIRED), resend with eventId`,
  };
}

export type RequestEventScope =
  | { kind: "event"; event: { id: string; name: string; slug: string; startDate: string | null } }
  | { kind: "annual"; year: number };

/**
 * How a resolved scope will be used. `access: "write"` refuses an archived event with 403
 * EVENT_READ_ONLY and drops archived candidates from an EVENT_REQUIRED list (all archived is
 * EVENT_READ_ONLY). The default is `"read"`, so an existing caller keeps its behavior. The check is
 * a fast-fail; a write that must not race an archive also asserts inside its transaction.
 */
/** The 409 message once archived candidates were dropped: the year may no longer match "more than one". */
const FILTERED_EVENT_REQUIRED = (year: number) => `Year ${year} needs an eventId; specify one of the listed events`;

export interface EventScopeOptions {
  access?: EventScopeAccess;
}

/**
 * Resolve a request's event scope or throw: unknown or foreign event -> 404, year that disagrees
 * with eventId -> 400, neither sent -> 400, ambiguous year -> 409 EVENT_REQUIRED. A year with no
 * event resolves to the annual path, which is today's behavior for that year.
 */
export async function resolveRequestEventScope(
  orgId: string,
  params: { year?: number; eventId?: string },
  options: EventScopeOptions = {},
): Promise<RequestEventScope> {
  const resolution = await resolveEventScope({ orgId, year: params.year, eventId: params.eventId });
  return scopeForAccess(resolution, options);
}

/**
 * Map a resolution to a request scope under `options.access`: a write refuses an archived event and
 * drops archived candidates (all archived is 403 EVENT_READ_ONLY). `filtered` says candidates were
 * already dropped upstream, so the 409 must not claim the year matches more than one event.
 */
function scopeForAccess(
  resolution: Awaited<ReturnType<typeof resolveEventScope>>,
  options: EventScopeOptions,
  filtered = false,
): RequestEventScope {
  const writable = options.access === "write" ? assertEventScopeWritable(resolution) : resolution;
  // When candidates were dropped, "matches more than one event" may no longer be true.
  const message =
    (filtered || writable !== resolution) && writable.status === "event_required"
      ? FILTERED_EVENT_REQUIRED(writable.year)
      : undefined;
  return scopeFromResolution(writable, message);
}

/** Map one `resolveEventScope` outcome to a request scope, or throw its API error. */
function scopeFromResolution(
  resolution: Awaited<ReturnType<typeof resolveEventScope>>,
  eventRequiredMessage?: string,
): RequestEventScope {
  switch (resolution.status) {
    case "event": {
      const { id, name, slug, startDate } = resolution.event;
      return { kind: "event", event: { id, name, slug, startDate } };
    }
    case "annual":
      return { kind: "annual", year: resolution.year };
    case "event_not_found":
      throw new NotFoundError("Event", resolution.eventId);
    case "year_mismatch":
      throw new ValidationError(`Event ${resolution.eventId} does not belong to year ${resolution.year}`, {
        year: "Does not match eventId",
      });
    case "invalid_year":
      throw new ValidationError(`Year must be between ${MIN_EVENT_SCOPE_YEAR} and ${MAX_EVENT_SCOPE_YEAR}`, {
        year: "Out of range",
      });
    case "scope_required":
      throw scopeRequiredError();
    case "event_required":
      throw new EventRequiredError(
        resolution.year,
        resolution.candidates.map(({ id, name, slug, startDate, endDate }) => ({ id, name, slug, startDate, endDate })),
        eventRequiredMessage,
      );
    default: {
      const unexpected: never = resolution;
      throw new Error(`Unexpected event scope resolution: ${JSON.stringify(unexpected)}`);
    }
  }
}

/**
 * An event scope's camp year (ADR-132, playa-0i3qp.11.107): the requested year, else the event's
 * camp year by `getEventCampYear` (its legacy camp-year mapping, else its start year), else none.
 * The one year rule for every event-scoped route: labels, the year whose unscoped
 * (`event_id IS NULL`) rows an event read also returns, and the year an event write stores. An
 * event mapped to 2026 that starts in 2027 is 2026, as a year-only request for 2026 already
 * resolves it, and an undated mapped event needs no `year`.
 */
export async function eventScopeYear(
  orgId: string,
  event: Extract<RequestEventScope, { kind: "event" }>["event"],
  requestedYear: number | undefined,
): Promise<number | undefined> {
  if (requestedYear !== undefined) return requestedYear;
  return (await getEventCampYear(orgId, event)) ?? undefined;
}

function scopeRequiredError() {
  return new ValidationError("Specify eventId or year", {
    eventId: "Required when year is absent",
    year: "Required when eventId is absent",
  });
}

/**
 * The org's configured active camp year, or null when none is configured. Never the server clock
 * (ADR-128, ADR-132). The single read of the configured-year default for /api/v1: a route whose
 * unscoped request has its own no-year answer (an empty list, a 409) calls this; every other route
 * goes through `requireConfiguredCampYear` or the resolvers below.
 */
export async function configuredCampYear(orgId: string): Promise<number | null> {
  return (await getActiveYear(orgId))?.year ?? null;
}

/** The org's configured active camp year, for a request that sends no scope. Never the server clock (ADR-128, ADR-132). */
export async function requireConfiguredCampYear(orgId: string): Promise<number> {
  const year = await configuredCampYear(orgId);
  if (year === null) throw new ValidationError("Specify eventId or year: no active camp year is configured");
  return year;
}

export type YearedEventScope =
  | { kind: "event"; event: Extract<RequestEventScope, { kind: "event" }>["event"]; year: number }
  | { kind: "annual"; year: number };

/**
 * Resolve a scope that must also carry a camp year: a request with neither param uses the
 * configured active camp year, then resolves like any year-only request. On the event path the
 * year is {@link eventScopeYear}: the requested one, else the event's camp year (legacy mapping,
 * then start year). The configured active year only finds the event and never stands in for a
 * requested year: active year 2027 resolving the sole event mapped to 2026 reads 2026 (#2487
 * review, one more instance of playa-0i3qp.11.112). An event with no camp year takes any explicit
 * year (playa-0i3qp.22), else the configured year it was found by; with neither it is 400 asking
 * for `year`.
 */
export async function resolveYearedEventScope(
  orgId: string,
  params: { year?: number; eventId?: string },
  options: EventScopeOptions = {},
): Promise<YearedEventScope> {
  const year = params.year ?? (params.eventId ? undefined : await requireConfiguredCampYear(orgId));
  const scope = await resolveRequestEventScope(orgId, { year, eventId: params.eventId }, options);
  return withScopeYear(orgId, scope, params.year, year);
}

/**
 * Label a resolved scope with its {@link eventScopeYear} for the requested year. `lookupYear`, the
 * year the event was found by (a configured default included), applies only to an event with no
 * camp year; 400 when neither gives one.
 */
async function withScopeYear(
  orgId: string,
  scope: RequestEventScope,
  requestedYear: number | undefined,
  lookupYear: number | undefined,
): Promise<YearedEventScope> {
  if (scope.kind === "annual") return scope;
  const eventYear = (await eventScopeYear(orgId, scope.event, requestedYear)) ?? lookupYear;
  if (eventYear === undefined) {
    throw new ValidationError("This event has no start date or camp year. Specify year to read it", {
      year: "Required for an event with no start date or camp year",
    });
  }
  return { kind: "event", event: scope.event, year: eventYear };
}

/** Event statuses a member embed may read: published, and archived read-only (ADR-128). */
const EMBED_READABLE_EVENT_STATUSES: ReadonlySet<string> = new Set(["published", "archived"]);

/**
 * `resolveYearedEventScope` for a member-facing embed route (ADR-132: "Public embed responses list
 * only published events"; ADR-128: drafts are admin-only). A draft is answered like a foreign
 * event: one draft matched by `eventId` or by year is 404, and a 409 EVENT_REQUIRED lists only
 * published candidates. When no candidate is published the year is 404, and when hiding leaves
 * one the request is still 409 (never pick an event for the caller) without claiming several. A
 * year that disagrees with `eventId` is also 404, since a 400 would confirm a hidden event.
 *
 * One lookup: the visibility check and the returned scope or error come from the same resolution,
 * so an event created or unpublished concurrently cannot slip past the filter. With
 * `access: "write"` an archived event is 403, reported on embed as `event_read_only`.
 */
export async function resolveEmbedYearedEventScope(
  orgId: string,
  params: { year?: number; eventId?: string },
  options: EventScopeOptions = {},
): Promise<YearedEventScope> {
  const year = params.year ?? (params.eventId ? undefined : await requireConfiguredCampYear(orgId));
  return withScopeYear(
    orgId,
    await resolveMemberVisibleEventScope(orgId, { year, eventId: params.eventId }, options),
    params.year,
    year,
  );
}

/**
 * {@link resolveEmbedYearedEventScope} for a member write that needs only the event's identity: an
 * event with no camp year sent without `year` resolves with `year: null` instead of 400, since the
 * event write takes `{ eventId }`. The year is still {@link eventScopeYear}. The member
 * visibility rule and the `access: "write"` archived-event guard apply unchanged. Never defaults a
 * year: the caller sends `year`, `eventId`, or both.
 */
export async function resolveEmbedEventIdentity(
  orgId: string,
  params: { year?: number; eventId?: string },
  options: EventScopeOptions = {},
): Promise<
  | { kind: "event"; event: Extract<RequestEventScope, { kind: "event" }>["event"]; year: number | null }
  | { kind: "annual"; year: number }
> {
  const scope = await resolveMemberVisibleEventScope(orgId, params, options);
  if (scope.kind === "annual") return scope;
  return { kind: "event", event: scope.event, year: (await eventScopeYear(orgId, scope.event, params.year)) ?? null };
}

/**
 * `resolveRequestEventScope` under the member visibility rule (ADR-128: drafts are admin-only), the
 * rule {@link resolveEmbedYearedEventScope} documents: a draft is answered like a foreign event, and
 * a 409 EVENT_REQUIRED lists only published candidates.
 */
async function resolveMemberVisibleEventScope(
  orgId: string,
  params: { year?: number; eventId?: string },
  options: EventScopeOptions,
): Promise<RequestEventScope> {
  const resolution = await resolveEventScope({ orgId, year: params.year, eventId: params.eventId });
  const notFound = () => new NotFoundError("Event", params.eventId);
  if (resolution.status === "event" && !EMBED_READABLE_EVENT_STATUSES.has(resolution.event.status)) throw notFound();
  if (resolution.status === "year_mismatch") throw notFound();
  if (resolution.status === "event_required") {
    const published = resolution.candidates.filter((candidate) => candidate.status === "published");
    if (published.length === 0) throw notFound();
    const message =
      published.length === resolution.candidates.length ? undefined : FILTERED_EVENT_REQUIRED(resolution.year);
    throw new EventRequiredError(
      resolution.year,
      published.map(({ id, name, slug, startDate, endDate }) => ({ id, name, slug, startDate, endDate })),
      message,
    );
  }
  // Visibility first: a hidden draft stays 404 and is never reported as read-only. Candidates above
  // are published only, so write access changes only an archived event match.
  return scopeFromResolution(options.access === "write" ? assertEventScopeWritable(resolution) : resolution);
}

/**
 * The scope a member-facing `/api/v1` route resolves for its caller (ADR-128: drafts are admin-only).
 * An active admin resolves every event, as on admin routes. Anyone else gets the embed rule: a
 * draft is 404, and a 409 EVENT_REQUIRED lists published events only.
 */
export function resolveCallerYearedEventScope(
  orgId: string,
  params: { year?: number; eventId?: string },
  seesDrafts: boolean,
  options: EventScopeOptions = {},
): Promise<YearedEventScope> {
  return seesDrafts
    ? resolveYearedEventScope(orgId, params, options)
    : resolveEmbedYearedEventScope(orgId, params, options);
}

/** {@link resolveCallerYearedEventScope} for a route that keeps its annual behavior with no scope: neither param is `{}`. */
export async function resolveOptionalCallerEventScope(
  orgId: string,
  params: { year?: number; eventId?: string },
  seesDrafts: boolean,
  options: EventScopeOptions = {},
): Promise<{ eventId?: string; year?: number }> {
  if (params.year === undefined && !params.eventId) return {};
  const scope = await resolveCallerYearedEventScope(orgId, params, seesDrafts, options);
  return scope.kind === "event" ? { eventId: scope.event.id, year: scope.year } : { year: scope.year };
}

/**
 * {@link resolveRequestEventScope} for a member-callable route (ADR-128: drafts are admin-only;
 * playa-0i3qp.11.127). An active admin (`seesDrafts`) resolves every event, as on admin routes.
 * For anyone else a hidden event reads exactly like an unknown id, 404 "Event not found":
 * - an explicit `eventId` takes the member visibility rule: a draft is 404, and so is a year that
 *   disagrees with it, so a 400 cannot confirm the event exists;
 * - a year-only request leaves drafts out of the year's events: one non-draft left resolves to it,
 *   only drafts read as the annual year, several non-drafts are 409 EVENT_REQUIRED listing no draft.
 * `access: "write"` still refuses an archived event with 403 EVENT_READ_ONLY, after visibility.
 */
export async function resolveCallerRequestEventScope(
  orgId: string,
  params: { year?: number; eventId?: string },
  seesDrafts: boolean,
  options: EventScopeOptions = {},
): Promise<RequestEventScope> {
  if (seesDrafts) return resolveRequestEventScope(orgId, params, options);
  return params.eventId
    ? resolveMemberVisibleEventScope(orgId, params, options)
    : resolveHidingDraftCandidates(orgId, params, options);
}

/**
 * {@link resolveOptionalEventIdentity} under the caller rule of {@link resolveCallerRequestEventScope}
 * (playa-0i3qp.11.127): neither param is `{}`; a hidden event is 404 for anyone but an active admin.
 */
export async function resolveCallerOptionalEventIdentity(
  orgId: string,
  params: { year?: number; eventId?: string },
  seesDrafts: boolean,
  options: EventScopeOptions = {},
): Promise<{ eventId?: string; year?: number }> {
  if (params.year === undefined && !params.eventId) return {};
  const scope = await resolveCallerRequestEventScope(orgId, params, seesDrafts, options);
  return scope.kind === "event" ? { eventId: scope.event.id } : { year: scope.year };
}

/**
 * Scope for an operation that keeps its annual behavior when no scope is sent, such as an id-keyed
 * write or a documented organization-wide read: neither param returns `{}`. Otherwise it resolves
 * like `resolveYearedEventScope`, returning the event (with its year label) or the annual year.
 */
export async function resolveOptionalEventScope(
  orgId: string,
  params: { year?: number; eventId?: string },
  options: EventScopeOptions = {},
): Promise<{ eventId?: string; year?: number }> {
  if (params.year === undefined && !params.eventId) return {};
  const scope = await resolveYearedEventScope(orgId, params, options);
  return scope.kind === "event" ? { eventId: scope.event.id, year: scope.year } : { year: scope.year };
}

/**
 * The scope a member self-read resolves for its caller (ADR-128: drafts are admin-only;
 * playa-0i3qp.11.126). An active admin (`seesDrafts`) resolves every event, as today. Anyone else:
 * - an explicit `eventId` takes the member visibility rule: a draft is 404 (a year that disagrees
 *   with it too, so a 400 cannot confirm a hidden event), an archived event stays readable;
 * - a year-only request, or the configured camp year when neither is sent, leaves drafts out of the
 *   year's events: one non-draft event left resolves to it, only drafts read as the annual year, and
 *   several non-drafts are 409 EVENT_REQUIRED listing no draft.
 * A draft created beside a camp's one published event therefore never turns members' reads into 409.
 * `access: "write"` refuses an archived event with 403 EVENT_READ_ONLY, after visibility, so a
 * member write resolves its scope here too (playa-0i3qp.11.127).
 */
export async function resolveMemberYearedEventScope(
  orgId: string,
  params: { year?: number; eventId?: string },
  seesDrafts: boolean,
  options: EventScopeOptions = {},
): Promise<YearedEventScope> {
  if (seesDrafts) return resolveYearedEventScope(orgId, params, options);
  const year = params.year ?? (params.eventId ? undefined : await requireConfiguredCampYear(orgId));
  const scope = params.eventId
    ? await resolveMemberVisibleEventScope(orgId, { year, eventId: params.eventId }, options)
    : await resolveHidingDraftCandidates(orgId, { year }, options);
  return withScopeYear(orgId, scope, params.year, year);
}

/** See {@link EventStorageScopeOptions.hideDraftCandidates}. */
async function resolveHidingDraftCandidates(
  orgId: string,
  params: { year?: number; eventId?: string },
  options: EventScopeOptions,
): Promise<RequestEventScope> {
  // An explicit event takes the visibility rule first, so a draft id is 404 like an unknown one.
  if (params.eventId) return resolveMemberVisibleEventScope(orgId, params, options);
  const resolution = await resolveEventScope({ orgId, year: params.year, eventId: params.eventId });
  // A year whose only event is a draft reads as a year with no event, so nothing reads that event.
  if (
    resolution.status === "event" &&
    resolution.event.status === "draft" &&
    params.eventId === undefined &&
    params.year !== undefined
  ) {
    return { kind: "annual", year: params.year };
  }
  if (resolution.status !== "event_required") return scopeForAccess(resolution, options);
  // Drafts only: an archived candidate stays, so the write guard below still refuses it (403).
  const visible = resolution.candidates.filter((candidate) => candidate.status !== "draft");
  if (visible.length === 0) return { kind: "annual", year: resolution.year };
  const [only] = visible;
  if (only && visible.length === 1) return scopeForAccess({ status: "event", event: only }, options);
  return scopeForAccess({ ...resolution, candidates: visible }, options, visible.length < resolution.candidates.length);
}

export interface EventStorageScopeOptions extends EventScopeOptions {
  /**
   * `false` applies the member visibility rule of {@link resolveCallerYearedEventScope}: a draft is
   * 404 and a 409 EVENT_REQUIRED lists published events only. The default resolves every event.
   */
  seesDrafts?: boolean;
  /**
   * For a non-admin's year-only request: drafts are left out of the year's events, and nothing
   * else is. A year whose only events are drafts resolves to the annual year. One non-draft event
   * left resolves to it, as a single-event year does; several are still 409, listing no draft.
   * Archived events stay candidates, so a write still refuses them with 403 EVENT_READ_ONLY.
   */
  hideDraftCandidates?: boolean;
}

/**
 * Like `resolveOptionalEventScope`, for data stored under a camp year (playa-0i3qp.11.3.10): an
 * event's year is its storage camp year, by the provenance-first rule of `getEventCampYear`, not
 * its start year. An event mapped to 2026 that starts in 2027 reads 2026, as the portal does, and
 * a mapped undated event resolves without `year`. An undated event with no mapping takes the
 * explicit `year`, else is 400. Neither param returns `{}`.
 */
export async function resolveOptionalEventStorageYear(
  orgId: string,
  params: { year?: number; eventId?: string },
  options: EventStorageScopeOptions = {},
): Promise<{ eventId?: string; year?: number }> {
  if (params.year === undefined && !params.eventId) return {};
  const scope =
    options.seesDrafts === false
      ? await resolveMemberVisibleEventScope(orgId, params, options)
      : options.hideDraftCandidates
        ? await resolveHidingDraftCandidates(orgId, params, options)
        : await resolveRequestEventScope(orgId, params, options);
  if (scope.kind === "annual") return { year: scope.year };
  const year = (await getEventCampYear(orgId, scope.event)) ?? params.year;
  if (year === undefined) {
    throw new ValidationError("This event has no camp year. Specify year to read it", {
      year: "Required for an event with no start date or camp-year mapping",
    });
  }
  return { eventId: scope.event.id, year };
}

/**
 * Like `resolveOptionalEventScope`, for an operation that needs only the event's identity and never
 * a year label: an undated event sent without `year` resolves to `{ eventId }` instead of 400.
 * The annual path still returns its `year`, which the caller must enforce on the target row.
 */
export async function resolveOptionalEventIdentity(
  orgId: string,
  params: { year?: number; eventId?: string },
  options: EventScopeOptions = {},
): Promise<{ eventId?: string; year?: number }> {
  if (params.year === undefined && !params.eventId) return {};
  const scope = await resolveRequestEventScope(orgId, params, options);
  return scope.kind === "event" ? { eventId: scope.event.id } : { year: scope.year };
}

/**
 * Resolve the scope of a route that requires one (ADR-132 rule 3): neither `year` nor `eventId` is
 * 400, never a defaulted year. Otherwise resolves like {@link resolveYearedEventScope}.
 */
export async function resolveRequiredYearedEventScope(
  orgId: string,
  params: { year?: number; eventId?: string },
  options: EventScopeOptions = {},
): Promise<YearedEventScope> {
  if (params.year === undefined && params.eventId === undefined) throw scopeRequiredError();
  return resolveYearedEventScope(orgId, params, options);
}

/**
 * Validation hook for a route that takes the event-scope params. Without it Hono answers a
 * malformed `eventId` or out-of-range `year` with its default body, which puts a ZodError object
 * in `error`; api-client then reports code UNKNOWN and message "[object Object]". This throws the
 * standard 400 `{ error, code, fields }` envelope instead. `zValidator` awaits the hook, so the
 * thrown error reaches `errorHandler`.
 */
export function rejectInvalidScopeParams<T>(
  result: { success: true } | { success: false; error: z.ZodError<T> },
): undefined {
  if (result.success) return undefined;
  const { formErrors, fieldErrors } = z.flattenError(result.error);
  const fields = Object.fromEntries(
    Object.entries(fieldErrors).map(([key, msgs]) => [key, (msgs as string[] | undefined)?.[0] ?? "Invalid"]),
  );
  // A root-level or `.refine` failure has no field; its message is the error itself.
  throw new ValidationError(formErrors[0] ?? "Invalid request parameters", fields);
}

/**
 * Filter for a list that is organization-wide by default: neither param keeps the unscoped list,
 * otherwise the request resolves like any other (404, 400, 409 EVENT_REQUIRED) and narrows to one
 * event, or to a year with no event.
 */
export async function resolveOptionalListScope(
  orgId: string,
  params: { year?: number; eventId?: string },
): Promise<{ eventId?: string; year?: number; annualOnly?: true }> {
  if (params.year === undefined && !params.eventId) return {};
  const scope = await resolveRequestEventScope(orgId, params);
  // The annual path is `event_id IS NULL`: backfilled event rows keep their year (ADR-132).
  return scope.kind === "event" ? { eventId: scope.event.id } : { year: scope.year, annualOnly: true };
}

/**
 * {@link resolveOptionalListScope} under the caller rule of {@link resolveCallerRequestEventScope}
 * (ADR-128, playa-0i3qp.11.127): for anyone but an active admin a hidden event is 404 before
 * anything else can answer, and a year leaves its drafts out. Neither param keeps the unscoped
 * list, so the caller also passes `hideDraftEvents` to the query for that all-years path.
 */
export async function resolveCallerOptionalListScope(
  orgId: string,
  params: { year?: number; eventId?: string },
  seesDrafts: boolean,
): Promise<{ eventId?: string; year?: number; annualOnly?: true }> {
  if (params.year === undefined && !params.eventId) return {};
  const scope = await resolveCallerRequestEventScope(orgId, params, seesDrafts);
  return scope.kind === "event" ? { eventId: scope.event.id } : { year: scope.year, annualOnly: true };
}

/**
 * `resolveYearedEventScope` as the `{ year, eventId? }` finance scope `@playa-os/portal-data` takes.
 * Call it after authorization, so an unauthorized caller learns nothing about events.
 *
 * Read access by default: dues and payment reconciliation stays allowed on an archived event.
 * `resolvePaymentWriteScope` passes `{ access: "write" }` for a finance write that is not
 * reconciliation (a config change, a reminder); see there.
 */
export async function resolvePaymentScope(
  orgId: string,
  params: { year?: number; eventId?: string },
  options: EventScopeOptions = {},
): Promise<{ year: number; eventId?: string }> {
  const scope = await resolveYearedEventScope(orgId, params, options);
  return scope.kind === "event" ? { year: scope.year, eventId: scope.event.id } : { year: scope.year };
}

/**
 * Finance scope for a write keyed on the event alone (widget upsert, fee tier, catalog tier, manual
 * payment, reminder, fee assignment, dues line). An event named by `eventId` is enough even when it
 * has no start date: on the event path `year` is only a label, so it falls back to the event's camp
 * year ({@link eventScopeYear}: legacy mapping, then start year), then the configured active camp
 * year, and is 400 only when none exists. Everything else resolves like `resolvePaymentScope`.
 *
 * Read access by default, so reconciliation (manual payments, dues lines, fee assignments) keeps
 * working on an archived event. A configuration write or reminder passes `{ access: "write" }`
 * (playa-0i3qp.11.2.42): an archived event, or a year whose events are all archived, is 403
 * EVENT_READ_ONLY, and a year with archived and writable events is 409 EVENT_REQUIRED listing only
 * the writable ones. This is a fast-fail; a transactional write also checks inside its transaction.
 */
export async function resolvePaymentWriteScope(
  orgId: string,
  params: { year?: number; eventId?: string },
  options: EventScopeOptions = {},
): Promise<{ year: number; eventId?: string }> {
  if (!params.eventId || params.year !== undefined) return resolvePaymentScope(orgId, params, options);
  const scope = await resolveRequestEventScope(orgId, { eventId: params.eventId }, options);
  if (scope.kind === "annual") return { year: scope.year };
  const label = (await eventScopeYear(orgId, scope.event, undefined)) ?? (await configuredCampYear(orgId));
  if (label === null) {
    throw new ValidationError("This event has no start date and no camp year is configured. Specify year", {
      year: "Required for an undated event when no camp year is configured",
    });
  }
  return { year: label, eventId: scope.event.id };
}
