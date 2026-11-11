import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getMemberFleetStatus, MemberBikeError, reserveMemberFleetBike } from "@playa-os/portal-data/members/bikes";
import {
  ConflictError as PortalConflictError,
  NotFoundError as PortalNotFoundError,
  ValidationError as PortalValidationError,
} from "@playa-os/portal-infra/errors";

import { ConflictError, NotFoundError, ValidationError } from "../../lib/errors";
import {
  EventReadOnlyErrorSchema,
  eventIdField,
  eventRequiredOrConflict409,
  eventScopeBody,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolveCallerYearedEventScope,
  type YearedEventScope,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { isActiveAdminMember, requireMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const error = z.object({ error: z.string(), code: z.string() });
const errors = {
  400: { content: { "application/json": { schema: error } }, description: "Invalid input" },
  401: { content: { "application/json": { schema: error } }, description: "Unauthorized" },
  403: { content: { "application/json": { schema: error } }, description: "Forbidden" },
  404: { content: { "application/json": { schema: error } }, description: "Not found" },
  409: eventRequiredOrConflict409(error, "Active reservation exists"),
  429: rateLimit429(error),
};
const scopeDescription =
  "For one event (`eventId`) or camp year (`year`). With neither, uses the camp's configured active camp year. A year that matches several events fails with EVENT_REQUIRED.";
const getRoute = createRoute({
  method: "get",
  path: "/members/me/bikes",
  tags: ["Bikes"],
  summary: "Read acting member's fleet bike choices, rental and waiver state",
  description: `${scopeDescription} On an event, the rental and waiver are that event's.`,
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object(eventScopeQuery).strict() },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            bikeTypes: z.array(
              z.object({ id: z.string(), name: z.string(), description: z.string().nullable(), available: z.number() }),
            ),
            rental: z
              .object({
                id: z.string(),
                status: z.string(),
                bikeType: z.string().nullable(),
                bikeNumber: z.string().nullable(),
              })
              .nullable(),
            hasSignedWaiver: z.boolean(),
            year: z.number(),
            eventId: eventIdField,
          }),
        },
      },
      description: "Member bike data",
    },
    ...errors,
  },
});
const reserveRoute = createRoute({
  method: "post",
  path: "/members/me/bikes",
  tags: ["Bikes"],
  summary: "Reserve a camp fleet bike for the acting member",
  description: `${scopeDescription} An event reservation needs the member's confirmed, attending participation; an archived event is refused with EVENT_READ_ONLY.`,
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z.object({ bikeTypeId: z.string().uuid(), ...eventScopeBody }).strict(),
        },
      },
    },
  },
  responses: {
    201: {
      content: {
        "application/json": {
          schema: z.object({
            id: z.string(),
            status: z.string(),
            depositAmount: z.number().nullable(),
            waiverSigned: z.boolean(),
          }),
        },
      },
      description: "Reservation created",
    },
    ...errors,
    403: {
      content: { "application/json": { schema: z.union([EventReadOnlyErrorSchema, error]) } },
      description: "Forbidden; or the event is archived and read-only (EVENT_READ_ONLY)",
    },
  },
});
async function run<T>(operation: () => Promise<T>) {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof PortalValidationError) throw new ValidationError(error.message);
    if (error instanceof PortalConflictError) throw new ConflictError(error.message);
    if (error instanceof PortalNotFoundError) throw new NotFoundError(error.message);
    if (!(error instanceof MemberBikeError)) throw error;
    if (error.code === "not_found") throw new NotFoundError(error.message);
    if (error.code === "conflict") throw new ConflictError(error.message);
    throw new ValidationError(error.message);
  }
}
export const memberBikesRouter = new OpenAPIHono();
memberBikesRouter.use("*", ...withApiKeyAndMember());
/** A resolved scope as the fleet functions' `year` / `eventId` (ADR-132). */
function fleetScope(scope: YearedEventScope): { year: number; eventId?: string } {
  return scope.kind === "event" ? { year: scope.year, eventId: scope.event.id } : { year: scope.year };
}
memberBikesRouter.openapi(
  getRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:read");
    const member = requireMember(c);
    const { profileId } = member;
    // With neither param, the configured camp year, resolved like a year-only request: its event
    // when it has one, else its annual rows (ADR-132). A draft is visible to an active admin only (ADR-128).
    const scope = fleetScope(
      await resolveCallerYearedEventScope(orgId, c.req.valid("query"), isActiveAdminMember(member)),
    );
    return c.json(await run(() => getMemberFleetStatus({ ...scope, orgId, profileId })), 200);
  },
  rejectInvalidScopeParams,
);
memberBikesRouter.openapi(
  reserveRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:write");
    const member = requireMember(c);
    const { profileId } = member;
    const { bikeTypeId, ...params } = c.req.valid("json");
    const scope = fleetScope(
      await resolveCallerYearedEventScope(orgId, params, isActiveAdminMember(member), { access: "write" }),
    );
    return c.json(await run(() => reserveMemberFleetBike({ bikeTypeId, ...scope, orgId, profileId })), 201);
  },
  rejectInvalidScopeParams,
);
