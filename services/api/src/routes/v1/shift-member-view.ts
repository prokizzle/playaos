import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getMemberShiftView } from "@playa-os/portal-data/shifts/member-view";

import {
  eventRequired409,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolveEmbedYearedEventScope,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const response = z
  .object({
    year: z.number().int(),
    eventId: z.string().uuid().nullable().openapi({ description: "The event read, or null on the annual path" }),
    arrivalDate: z.string().nullable(),
    departureDate: z.string().nullable(),
    shifts: z.array(
      z.object({
        signupId: z.string(),
        shiftId: z.string(),
        shiftTypeName: z.string(),
        shiftDate: z.string(),
        startTime: z.string().nullable(),
        endTime: z.string().nullable(),
        status: z.string().nullable(),
        coworkers: z.array(z.string()),
      }),
    ),
  })
  .openapi("MemberShiftView");
const error = z.object({ error: z.string(), code: z.string() });
const rejected = { description: "Request rejected", content: { "application/json": { schema: error } } };
const route = createRoute({
  method: "get",
  path: "/members/shifts/view",
  tags: ["Shifts"],
  summary: "Read your published assignments, coworkers and travel dates for an event or year",
  description:
    "Scope with `eventId` or `year` (ADR-132). With neither, the configured active camp year; 400 when none is configured. An event reads that event's shifts and the member's participation travel dates; a year reads that year's shifts not tied to an event and the member's camp-year travel dates. An unknown event is 404, and a year matching several events fails with 409 EVENT_REQUIRED.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object(eventScopeQuery) },
  responses: {
    200: { description: "Member shifts", content: { "application/json": { schema: response } } },
    400: rejected,
    401: rejected,
    403: rejected,
    404: rejected,
    409: eventRequired409,
    429: rateLimit429(error),
  },
});
export const shiftMemberViewRouter = new OpenAPIHono();
shiftMemberViewRouter.use("*", ...withApiKeyAndMember());
shiftMemberViewRouter.openapi(
  route,
  async (c) => {
    const { orgId } = requireApiScope(c, "shifts:read");
    const member = requireMember(c);
    // Member read (ADR-128): a draft event is 404 and an ambiguous year lists only published events.
    const resolved = await resolveEmbedYearedEventScope(orgId, c.req.valid("query"));
    const scope =
      resolved.kind === "event" ? { year: resolved.year, eventId: resolved.event.id } : { year: resolved.year };
    return c.json(await getMemberShiftView(orgId, member.profileId, scope), 200);
  },
  rejectInvalidScopeParams,
);
