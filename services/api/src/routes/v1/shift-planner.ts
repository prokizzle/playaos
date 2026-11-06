import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getShiftPlannerData } from "@playa-os/portal-data/shifts/planner";
import type { ShiftScope } from "@playa-os/portal-data/shifts/scope";

import {
  eventRequired409,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolveYearedEventScope,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const Shelter = z.object({ id: z.string(), name: z.string(), shelterType: z.string() });
const Response = z
  .object({
    year: z.number(),
    eventId: z.string().uuid().nullable().openapi({ description: "The event read, or null on the annual path" }),
    shelters: z.array(Shelter),
    members: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        email: z.string().nullable(),
        dietaryRestrictions: z.array(z.string()).nullable(),
        shiftCapabilities: z.array(z.string()).nullable(),
        arrivalDate: z.string().nullable(),
        departureDate: z.string().nullable(),
        shelters: z.array(Shelter),
      }),
    ),
  })
  .openapi("ShiftPlannerData");
const ErrorSchema = z.object({ error: z.string(), code: z.string() });
const errorResponse = { description: "Request rejected", content: { "application/json": { schema: ErrorSchema } } };
const route = createRoute({
  method: "get",
  path: "/admin/shifts/planner",
  tags: ["Shifts"],
  summary: "Read member travel and shelter eligibility for shift planning",
  description:
    "Scope with `eventId` or `year` (ADR-132). With neither, the org's configured active camp year; 400 when none is configured. An event lists its confirmed, attending participants with their participation travel dates and that event's shelters; a year lists active members with that year's travel dates and the year's untagged shelters. An unknown event is 404, and a year matching several events fails with 409 EVENT_REQUIRED.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object(eventScopeQuery) },
  responses: {
    200: { description: "Planner membership snapshot", content: { "application/json": { schema: Response } } },
    400: errorResponse,
    401: errorResponse,
    403: errorResponse,
    404: errorResponse,
    409: eventRequired409,
    429: rateLimit429(ErrorSchema),
  },
});
export const shiftPlannerRouter = new OpenAPIHono();
shiftPlannerRouter.use("*", ...withApiKeyAndMember());
/** Resolve after authorization, so an unauthorized caller learns nothing about events. */
async function plannerScope(orgId: string, params: { year?: number; eventId?: string }): Promise<ShiftScope> {
  const scope = await resolveYearedEventScope(orgId, params);
  return scope.kind === "event" ? { year: scope.year, eventId: scope.event.id } : { year: scope.year };
}
shiftPlannerRouter.openapi(
  route,
  async (c) => {
    const { orgId } = requireApiScope(c, "shifts:read");
    requireApiScope(c, "members:read");
    requireAdminMember(c);
    const scope = await plannerScope(orgId, c.req.valid("query"));
    return c.json(await getShiftPlannerData(orgId, scope), 200);
  },
  rejectInvalidScopeParams,
);
