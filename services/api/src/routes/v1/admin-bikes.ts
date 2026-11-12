import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { ContractError } from "@playa-os/portal-data/contracts";
import { BIKE_STATUSES, RENTAL_STATUSES } from "@playa-os/portal-data/contracts/inventory";
import { AdminBikeError, runAdminBikeOperation } from "@playa-os/portal-data/members/admin-bikes";

import { ApiError } from "../../lib/errors";
import {
  eventReadOnlyOrForbidden403,
  eventRequired409,
  eventScopeBody,
  requireConfiguredCampYear,
  resolveOptionalEventStorageYear,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const id = z.string().uuid();
const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("checkout"), rentalId: id, bikeInventoryId: id }).strict(),
  z
    .object({
      action: z.literal("return"),
      rentalId: id,
      depositStatus: z.enum(["refunded", "forfeited"]),
      damageNotes: z.string().optional(),
    })
    .strict(),
  z
    .object({ action: z.literal("add"), bikeId: z.string().trim().min(1), typeId: id, notes: z.string().optional() })
    .strict(),
  z.object({ action: z.literal("mark_paid"), rentalId: id, confirmationNumber: z.string().trim().min(1) }).strict(),
  z
    .object({
      action: z.literal("bike_status"),
      bikeId: id,
      status: z.enum(BIKE_STATUSES),
      notes: z.string().optional(),
    })
    .strict(),
  z.object({ action: z.literal("rental_status"), rentalId: id, status: z.enum(RENTAL_STATUSES) }).strict(),
  z.object({ action: z.literal("nudge_interest"), ...eventScopeBody }).strict(),
  z.object({ action: z.literal("booking_link"), memberId: id }).strict(),
]);
const error = z.object({ error: z.string(), code: z.string() });
const route = createRoute({
  method: "post",
  path: "/admin/bikes/operations",
  tags: ["Bikes"],
  summary: "Manage in-house bike rentals and interest notifications",
  description:
    "`nudge_interest` is scoped with `eventId` or `year` (ADR-132). With neither, the org's configured active camp year; 400 when none is configured. An unknown event is 404, a year matching several events is 409 EVENT_REQUIRED, an archived event is 403 EVENT_READ_ONLY, and a draft event is 400 EVENT_DRAFT (its participants cannot open it). An event's year is its storage camp year (legacy mapping, else start year), so a mapped undated event needs no `year` and a request `year` never overrides the mapping. On an event, it emails that event's attending participants who have not answered the event's bike question; a year with no event emails the year's annual unanswered members. The other operations act on one rental, bike or member and take no scope.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { required: true, content: { "application/json": { schema: body } } } },
  responses: {
    200: {
      description: "Operation completed",
      content: {
        "application/json": {
          schema: z.object({ success: z.literal(true), sent: z.number().optional(), failed: z.number().optional() }),
        },
      },
    },
    400: { description: "Invalid operation", content: { "application/json": { schema: error } } },
    401: { description: "Unauthorized", content: { "application/json": { schema: error } } },
    403: eventReadOnlyOrForbidden403(error, "Forbidden"),
    404: { description: "Not found", content: { "application/json": { schema: error } } },
    409: eventRequired409,
    429: rateLimit429(error),
    503: { description: "Email unavailable", content: { "application/json": { schema: error } } },
  },
});
export const adminBikesRouter = new OpenAPIHono();
adminBikesRouter.use("*", ...withApiKeyAndMember());
adminBikesRouter.openapi(route, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const actor = requireAdminMember(c);
  const input = c.req.valid("json");
  if (input.action === "booking_link" || input.action === "nudge_interest") requireApiScope(c, "emails:write");
  try {
    // The nudge reads one scope (ADR-132): the requested event or year, else the configured camp
    // year, which resolves to its only event (409 EVENT_REQUIRED when it has several).
    const operation = input.action === "nudge_interest" ? await nudgeOperation(orgId, input) : input;
    return c.json(await runAdminBikeOperation(orgId, actor.profileId, operation), 200);
  } catch (err) {
    if (err instanceof ContractError) throw new ApiError(err.message, "VALIDATION", 400);
    // A conflict (rental not reserved, bike not available) stays the 400 VALIDATION this route has always returned.
    // A domain reason (e.g. EVENT_WINDOW_REQUIRED) is the code a caller branches on. It is returned,
    // not thrown, because ApiError's codes are a closed set.
    if (err instanceof AdminBikeError) {
      if (err.code === "not_found") return c.json({ error: err.message, code: err.reason ?? "NOT_FOUND" }, 404);
      if (err.code === "delivery") return c.json({ error: err.message, code: err.reason ?? "UNKNOWN" }, 503);
      return c.json({ error: err.message, code: err.reason ?? "VALIDATION" }, 400);
    }
    throw err;
  }
});

async function nudgeOperation(orgId: string, input: { eventId?: string; year?: number }) {
  // Neither param: the configured camp year, resolved before the event so a year with one event
  // nudges that event's participants.
  const params = input.year === undefined && !input.eventId ? { year: await requireConfiguredCampYear(orgId) } : input;
  // Member outreach for an event is a write: an archived event is 403, like the event writers. An
  // event's year is its storage camp year (mapping first, then start year), never a request year
  // that contradicts the mapping: its shared documents and annual answers are keyed by it.
  const scope = await resolveOptionalEventStorageYear(orgId, params, { access: "write" });
  const year = scope.year ?? (await requireConfiguredCampYear(orgId));
  return { action: "nudge_interest" as const, scope: { eventId: scope.eventId ?? null, year } };
}
