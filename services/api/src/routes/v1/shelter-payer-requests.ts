import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  listPendingPayerRequests,
  requestPayerShelter,
  resolvePayerRequests,
} from "@playa-os/portal-data/shelters/payer-requests";

import { ConflictError, EventReadOnlyError, ForbiddenError, NotFoundError, ValidationError } from "../../lib/errors";
import {
  configuredCampYear,
  type EventScopeOptions,
  eventRequiredOrConflict409,
  eventScopeBody,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolveCallerOptionalEventIdentity,
  resolveCallerRequestEventScope,
  resolveMemberYearedEventScope,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { isActiveAdminMember, requireMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { requireShelterInAnnualScope } from "./shared/annual-shelter-scope";
import { rateLimit429 } from "./shared/rate-limit-response";

const error = z.object({ error: z.string(), code: z.string() });
const errors = {
  400: { content: { "application/json": { schema: error } }, description: "Invalid input or camp year" },
  401: { content: { "application/json": { schema: error } }, description: "Member token required" },
  403: { content: { "application/json": { schema: error } }, description: "Forbidden" },
  404: {
    content: { "application/json": { schema: error } },
    description: "Event, member, shelter or request not found",
  },
  409: eventRequiredOrConflict409(error, "Shelter at capacity"),
  429: rateLimit429(error),
};
const requestRoute = createRoute({
  method: "post",
  path: "/shelters/payer-requests",
  tags: ["Shelters"],
  summary: "Request a shelter from another member before they register it",
  description:
    "Scope with `eventId` or `year` (ADR-132); with neither, the active camp year. An event request needs the acting member to be a confirmed, attending participant of the published event.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z.object({ payerUserId: z.string().uuid(), ...eventScopeBody }).strict(),
        },
      },
    },
  },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ existingShelterId: z.string().nullable() }) } },
      description: "Existing shelter or pending request",
    },
    ...errors,
  },
});
const listRoute = createRoute({
  method: "get",
  path: "/shelters/payer-requests",
  tags: ["Shelters"],
  summary: "List the acting payer's pending shelter requests",
  description:
    "Scope with `eventId` or `year` (ADR-132); with neither, the active camp year, or an empty list when none is configured.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object(eventScopeQuery) },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            data: z.array(z.object({ assignmentId: z.string(), userId: z.string(), name: z.string().nullable() })),
          }),
        },
      },
      description: "Pending requests",
    },
    ...errors,
  },
});
const resolveRoute = createRoute({
  method: "post",
  path: "/shelters/payer-requests/resolve",
  tags: ["Shelters"],
  summary: "Resolve payer requests into the acting owner's shelter",
  description:
    "The shelter decides the scope: an event shelter resolves that event's requests. A sent `eventId` (or a year that resolves to an event) must match the shelter.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z
            .object({
              ...eventScopeBody,
              shelterId: z.string().uuid(),
              decisions: z
                .array(z.object({ assignmentId: z.string().uuid(), approved: z.boolean() }).strict())
                .min(1)
                .max(100),
            })
            .strict(),
        },
      },
    },
  },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ success: z.literal(true) }) } },
      description: "Requests resolved",
    },
    ...errors,
  },
});
function fail(result: { code: string; error: string }, eventId?: string): never {
  if (result.code === "not_found") throw new NotFoundError(result.error);
  // An archived event (ADR-132) answers 403 EVENT_READ_ONLY, like every other archived refusal.
  if (result.code === "read_only") throw new EventReadOnlyError(result.error, eventId);
  if (result.code === "forbidden") throw new ForbiddenError(result.error);
  if (result.code === "conflict") throw new ConflictError(result.error);
  throw new ValidationError(result.error);
}
export const shelterPayerRequestsRouter = new OpenAPIHono();
shelterPayerRequestsRouter.use("*", ...withApiKeyAndMember());
/**
 * Neither param: the active camp year, resolved like a year-only call. Drafts are admin-only
 * (ADR-128): for anyone else a draft `eventId` is 404 before the year is checked.
 */
async function payerScope(
  orgId: string,
  params: { year?: number; eventId?: string },
  seesDrafts: boolean,
  options: EventScopeOptions = {},
) {
  const scope = await resolveMemberYearedEventScope(orgId, params, seesDrafts, options);
  return scope.kind === "event" ? { year: scope.year, eventId: scope.event.id } : { year: scope.year };
}
shelterPayerRequestsRouter.openapi(
  requestRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:write");
    const member = requireMember(c);
    const { payerUserId, year, eventId } = c.req.valid("json");
    const scope = await payerScope(orgId, { year, eventId }, isActiveAdminMember(member), { access: "write" });
    const result = await requestPayerShelter({ payerUserId, ...scope, orgId, userId: member.profileId });
    if (!result.ok) fail(result, "eventId" in scope ? scope.eventId : undefined);
    return c.json(result.value, 200);
  },
  rejectInvalidScopeParams,
);
shelterPayerRequestsRouter.openapi(
  listRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:read");
    const member = requireMember(c);
    const params = c.req.valid("query");
    let year = params.year;
    if (year === undefined && !params.eventId) {
      // No scope and no active camp year has always meant nothing pending. Otherwise resolve the
      // active year once here and pass it on, so the scope resolver does not read it again.
      const configured = await configuredCampYear(orgId);
      if (configured === null) return c.json({ data: [] }, 200);
      year = configured;
    }
    // The event path filters on the event alone, so an undated event needs no year label. Drafts are
    // admin-only (ADR-128, playa-0i3qp.11.127).
    const resolved = await resolveCallerRequestEventScope(
      orgId,
      { year, eventId: params.eventId },
      isActiveAdminMember(member),
    );
    const scope = resolved.kind === "event" ? { eventId: resolved.event.id } : { year: resolved.year };
    return c.json({ data: await listPendingPayerRequests({ ...scope, orgId, userId: member.profileId }) }, 200);
  },
  rejectInvalidScopeParams,
);
shelterPayerRequestsRouter.openapi(
  resolveRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:write");
    const member = requireMember(c);
    const { year, eventId: requestedEventId, ...body } = c.req.valid("json");
    const scope = await resolveCallerOptionalEventIdentity(
      orgId,
      { year, eventId: requestedEventId },
      isActiveAdminMember(member),
      { access: "write" },
    );
    // An annual year must name the shelter's own year; with no scope the shelter decides it.
    await requireShelterInAnnualScope(orgId, body.shelterId, scope);
    const result = await resolvePayerRequests({ ...body, eventId: scope.eventId, orgId, userId: member.profileId });
    if (!result.ok) fail(result, scope.eventId);
    return c.json(result.value, 200);
  },
  rejectInvalidScopeParams,
);
