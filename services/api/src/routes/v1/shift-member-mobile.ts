import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { ShiftAdminOperationError } from "@playa-os/portal-data/shifts/admin-operations";
import {
  getMobileShifts,
  runMemberShiftAction,
  ShiftEventReadOnlyError,
  ShiftNotParticipantError,
  ShiftSchedulingDisabledError,
} from "@playa-os/portal-data/shifts/member-mobile";
import type { ShiftScope } from "@playa-os/portal-data/shifts/scope";

import {
  ConflictError,
  EventReadOnlyError,
  ForbiddenError,
  NotFoundError,
  NotParticipantError,
  ValidationError,
} from "../../lib/errors";
import {
  eventReadOnlyOrForbidden403,
  eventRequired409,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolveEmbedYearedEventScope,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const error = z.object({ error: z.string(), code: z.string() });
const rejected = { description: "Request rejected", content: { "application/json": { schema: error } } };
const errors = {
  400: rejected,
  401: rejected,
  403: eventReadOnlyOrForbidden403(error, "Request rejected"),
  404: rejected,
  409: rejected,
  429: rateLimit429(error),
};
const mobile = z
  .object({
    year: z.number().int(),
    eventId: z.string().uuid().nullable().openapi({ description: "The event read, or null on the annual path" }),
    shifts: z.array(
      z.object({
        id: z.string(),
        date: z.string(),
        startTime: z.string().nullable(),
        endTime: z.string().nullable(),
        maxSlots: z.number(),
        type: z.object({ id: z.string(), name: z.string(), description: z.string().nullable() }),
        currentSignups: z.number(),
        isFull: z.boolean(),
        isSignedUp: z.boolean(),
        isEligible: z.boolean(),
        signupId: z.string().optional(),
        signupStatus: z.string().nullable().optional(),
      }),
    ),
    profile: z.object({
      arrivalDate: z.string().nullable(),
      departureDate: z.string().nullable(),
      status: z.string().nullable(),
    }),
  })
  .openapi("MobileShifts");
const get = createRoute({
  method: "get",
  path: "/members/shifts/mobile",
  tags: ["Shifts"],
  summary: "Read member mobile shifts with attendance eligibility for an event or year",
  description:
    "Scope with `eventId` or `year` (ADR-132). With neither, the configured active camp year; 400 when none is configured. An event reads that event's shifts, with eligibility from the member's participation; a year reads that year's shifts not tied to an event. An unknown event is 404, and a year matching several events fails with 409 EVENT_REQUIRED.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({
      type: z.enum(["available", "my-shifts"]).default("available"),
      date: z.string().date(),
      ...eventScopeQuery,
    }),
  },
  responses: {
    200: { description: "Mobile shifts", content: { "application/json": { schema: mobile } } },
    ...errors,
    409: eventRequired409,
  },
});
const post = createRoute({
  method: "post",
  path: "/members/shifts/actions",
  tags: ["Shifts"],
  summary: "Sign yourself up or cancel with the Waffles mobile attendance and capacity rules",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z.discriminatedUnion("action", [
            z.object({ action: z.literal("signup"), shiftId: z.string().uuid() }).strict(),
            z.object({ action: z.literal("cancel"), signupId: z.string().uuid() }).strict(),
          ]),
        },
      },
    },
  },
  responses: {
    200: { description: "Saved", content: { "application/json": { schema: z.object({ success: z.literal(true) }) } } },
    ...errors,
  },
});
function reject(error: unknown): never {
  if (error instanceof ShiftNotParticipantError) throw new NotParticipantError(error.message);
  if (error instanceof ShiftEventReadOnlyError) throw new EventReadOnlyError(error.message);
  if (error instanceof ShiftSchedulingDisabledError) throw new ForbiddenError(error.message);
  if (error instanceof ShiftAdminOperationError) {
    if (error.code === "not_found") throw new NotFoundError(error.message);
    if (error.code === "conflict") throw new ConflictError(error.message);
    throw new ValidationError(error.message);
  }
  throw error;
}
export const shiftMemberMobileRouter = new OpenAPIHono();
shiftMemberMobileRouter.use("*", ...withApiKeyAndMember());
shiftMemberMobileRouter.openapi(
  get,
  async (c) => {
    const { orgId } = requireApiScope(c, "shifts:read");
    const actor = requireMember(c);
    const { type, date, year, eventId } = c.req.valid("query");
    // Member read (ADR-128): a draft event is 404 and an ambiguous year lists only published events.
    const resolved = await resolveEmbedYearedEventScope(orgId, { year, eventId });
    const scope: ShiftScope =
      resolved.kind === "event" ? { year: resolved.year, eventId: resolved.event.id } : { year: resolved.year };
    try {
      const result = await getMobileShifts(orgId, actor.profileId, type, date, scope);
      return c.json({ year: scope.year, eventId: scope.eventId ?? null, ...result }, 200);
    } catch (error) {
      return reject(error);
    }
  },
  rejectInvalidScopeParams,
);
shiftMemberMobileRouter.openapi(post, async (c) => {
  const { orgId } = requireApiScope(c, "shifts:write");
  const actor = requireMember(c);
  try {
    return c.json(await runMemberShiftAction(orgId, actor.profileId, c.req.valid("json")), 200);
  } catch (error) {
    return reject(error);
  }
});
