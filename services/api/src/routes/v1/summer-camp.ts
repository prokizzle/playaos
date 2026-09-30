import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { ContractError } from "@playa-os/portal-data/contracts";
import {
  cancelSummerCampRsvp,
  type getSummerCampEvent,
  getSummerCampRsvp,
  listActiveSummerCampEvents,
  upsertSummerCampRsvp,
} from "@playa-os/portal-data/summer-camp/rsvp";
import { NotFoundError as ActionNotFoundError } from "@playa-os/portal-infra/errors";

import { ConflictError, NotFoundError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

/** portal-data throws domain errors; the API handler only maps `ApiError`. */
function toApiError(err: unknown): never {
  if (err instanceof ContractError) throw new ConflictError(err.message);
  if (err instanceof ActionNotFoundError) throw new NotFoundError("Summer camp RSVP");
  throw err;
}

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("SummerCampError");

const SummerCampEventSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string(),
    year: z.number().int(),
    startDate: z.string(),
    endDate: z.string(),
    location: z.string().nullable(),
    description: z.string().nullable(),
    tagline: z.string().nullable(),
    maxAttendees: z.number().int().nullable(),
    registrationDeadline: z.string().nullable(),
    availableNights: z.array(z.string()),
    costPerNight: z.string().nullable(),
  })
  .openapi("SummerCampEvent");

const SummerCampRsvpSchema = z
  .object({
    id: z.string().uuid(),
    eventId: z.string().uuid(),
    status: z.enum(["pending", "confirmed", "cancelled"]),
    nightsAttending: z.array(z.string()),
    isDayTripOnly: z.boolean(),
    dietaryRestrictions: z.string().nullable(),
    notes: z.string().nullable(),
  })
  .openapi("SummerCampRsvp");

const RsvpBodySchema = z
  .object({
    nightsAttending: z.array(z.string()).default([]),
    isDayTripOnly: z.boolean().default(false),
    dietaryRestrictions: z.string().nullish(),
    notes: z.string().nullish(),
  })
  .openapi("SummerCampRsvpBody");

type EventRow = NonNullable<Awaited<ReturnType<typeof getSummerCampEvent>>>;
type RsvpRow = NonNullable<Awaited<ReturnType<typeof getSummerCampRsvp>>>;

function presentEvent(event: EventRow) {
  return {
    id: event.id,
    name: event.name,
    year: event.year,
    startDate: event.startDate,
    endDate: event.endDate,
    location: event.location,
    description: event.description,
    tagline: event.tagline,
    maxAttendees: event.maxAttendees,
    registrationDeadline: event.registrationDeadline,
    availableNights: Array.isArray(event.availableNights) ? (event.availableNights as string[]) : [],
    costPerNight: event.costPerNight,
  };
}

function presentRsvp(rsvp: RsvpRow) {
  return {
    id: rsvp.id,
    eventId: rsvp.eventId,
    status: rsvp.status as "pending" | "confirmed" | "cancelled",
    nightsAttending: Array.isArray(rsvp.nightsAttending) ? (rsvp.nightsAttending as string[]) : [],
    isDayTripOnly: rsvp.isDayTripOnly,
    dietaryRestrictions: rsvp.dietaryRestrictions,
    notes: rsvp.notes,
  };
}

const errorResponses = {
  401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
  403: { content: { "application/json": { schema: ErrorSchema } }, description: "Forbidden" },
  404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
  409: { content: { "application/json": { schema: ErrorSchema } }, description: "At capacity / invalid transition" },
  429: rateLimit429(ErrorSchema),
};

const listEventsRoute = createRoute({
  method: "get",
  path: "/summer-camp/events",
  tags: ["Summer Camp"],
  summary: "List summer-camp events",
  description: "Active summer-camp (work-weekend) events for the org (PLA-1270).",
  security: [{ apiKey: [], memberToken: [] }],
  responses: {
    200: {
      content: { "application/json": { schema: z.array(SummerCampEventSchema) } },
      description: "Events",
    },
    ...errorResponses,
  },
});

const getRsvpRoute = createRoute({
  method: "get",
  path: "/summer-camp/events/{eventId}/rsvp",
  tags: ["Summer Camp"],
  summary: "The acting member's RSVP",
  description: "PLA-1270. `null` when the member has not RSVP'd.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: z.object({ eventId: z.string().uuid() }) },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ rsvp: SummerCampRsvpSchema.nullable() }) } },
      description: "RSVP or null",
    },
    ...errorResponses,
  },
});

const putRsvpRoute = createRoute({
  method: "put",
  path: "/summer-camp/events/{eventId}/rsvp",
  tags: ["Summer Camp"],
  summary: "Create or confirm the member's RSVP",
  description: "PLA-1270. Enforces the status machine and event capacity.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ eventId: z.string().uuid() }),
    body: { content: { "application/json": { schema: RsvpBodySchema } }, required: true },
  },
  responses: {
    200: { content: { "application/json": { schema: SummerCampRsvpSchema } }, description: "RSVP" },
    ...errorResponses,
  },
});

const deleteRsvpRoute = createRoute({
  method: "delete",
  path: "/summer-camp/events/{eventId}/rsvp",
  tags: ["Summer Camp"],
  summary: "Cancel the member's RSVP",
  description: "PLA-1270.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: z.object({ eventId: z.string().uuid() }) },
  responses: {
    200: { content: { "application/json": { schema: SummerCampRsvpSchema } }, description: "Cancelled RSVP" },
    ...errorResponses,
  },
});

export const summerCampRouter = new OpenAPIHono();

summerCampRouter.use("*", ...withApiKeyAndMember());

summerCampRouter.openapi(listEventsRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const events = await listActiveSummerCampEvents(orgId);
  return c.json(events.map(presentEvent), 200);
});

summerCampRouter.openapi(getRsvpRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const member = requireMember(c);
  const { eventId } = c.req.valid("param");
  const rsvp = await getSummerCampRsvp(orgId, member.profileId, eventId);
  return c.json({ rsvp: rsvp ? presentRsvp(rsvp) : null }, 200);
});

summerCampRouter.openapi(putRsvpRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const member = requireMember(c);
  const { eventId } = c.req.valid("param");
  const body = c.req.valid("json");
  const rsvp = await upsertSummerCampRsvp({
    orgId,
    profileId: member.profileId,
    eventId,
    nightsAttending: body.nightsAttending,
    isDayTripOnly: body.isDayTripOnly,
    dietaryRestrictions: body.dietaryRestrictions ?? null,
    notes: body.notes ?? null,
  }).catch(toApiError);
  return c.json(presentRsvp(rsvp), 200);
});

summerCampRouter.openapi(deleteRsvpRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const member = requireMember(c);
  const { eventId } = c.req.valid("param");
  const rsvp = await cancelSummerCampRsvp({ orgId, profileId: member.profileId, eventId }).catch(toApiError);
  return c.json(presentRsvp(rsvp), 200);
});
