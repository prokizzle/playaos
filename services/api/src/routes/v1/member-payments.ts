import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getMemberPaymentsPage, MemberPaymentsUnavailableError } from "@playa-os/portal-data/payments/member-page";

import { ApiError } from "../../lib/errors";
import {
  configuredCampYear,
  eventRequired409,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolveMemberYearedEventScope,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { isActiveAdminMember, requireMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const text = z.string().nullable();
const pageSchema = z
  .object({
    year: z.number().int(),
    eventId: z.string().uuid().nullable().openapi({ description: "The event read, or null on the annual path" }),
    duesStatus: z.object({
      hasPaidBaseDues: z.boolean(),
      hasPaidRvDues: z.boolean(),
      ownsRvShelter: z.boolean(),
      rvAmperage: z.number().nullable(),
      rvType: text,
      totalPaid: z.number(),
    }),
    payments: z.array(
      z.object({ id: z.string(), amount: z.number(), paymentMethod: text, paymentStatus: text, paymentDate: text }),
    ),
    donationWidgetId: text,
  })
  .openapi("MemberPaymentsOverview");
const error = z.object({ error: z.string(), code: z.string() });
const route = createRoute({
  method: "get",
  path: "/members/me/payment-overview",
  tags: ["Payments"],
  summary: "Read the acting member's dues and payment history for an event or year",
  description:
    "Scope with `eventId` or `year` (ADR-132). With neither, the configured active camp year; 503 when none is configured. An unknown event is 404, and a year matching several events fails with 409 EVENT_REQUIRED. An event reads the member's `event_member_dues_status` row, the payments with a dues line for that event, and the event's donation widget; a member who does not participate in the event gets 503.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object(eventScopeQuery) },
  responses: {
    200: { description: "Own payment overview", content: { "application/json": { schema: pageSchema } } },
    400: { description: "Invalid scope", content: { "application/json": { schema: error } } },
    401: { description: "Member session required", content: { "application/json": { schema: error } } },
    403: { description: "Camp read scope required", content: { "application/json": { schema: error } } },
    404: { description: "Event not found", content: { "application/json": { schema: error } } },
    409: eventRequired409,
    429: rateLimit429(error),
    503: {
      description: "Member payment information is unavailable for the scope",
      content: { "application/json": { schema: error } },
    },
  },
});
/** The configured camp year for a request with no scope; none is the 503 payments-unavailable answer. */
async function configuredPaymentYear(orgId: string): Promise<number> {
  const year = await configuredCampYear(orgId);
  if (year === null) throw new MemberPaymentsUnavailableError("No active camp year is configured for payments");
  return year;
}

export const memberPaymentsRouter = new OpenAPIHono();
memberPaymentsRouter.use("*", ...withApiKeyAndMember());
memberPaymentsRouter.openapi(
  route,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:read");
    const member = requireMember(c);
    const { profileId } = member;
    c.header("Cache-Control", "private, no-store");
    try {
      const params = c.req.valid("query");
      const year = params.year ?? (params.eventId ? undefined : await configuredPaymentYear(orgId));
      // Drafts are admin-only (ADR-128, playa-0i3qp.11.127): a hidden event is 404 like an unknown one.
      const resolved = await resolveMemberYearedEventScope(
        orgId,
        { year, eventId: params.eventId },
        isActiveAdminMember(member),
      );
      const scope =
        resolved.kind === "event" ? { year: resolved.year, eventId: resolved.event.id } : { year: resolved.year };
      return c.json(pageSchema.parse(await getMemberPaymentsPage({ orgId, profileId, scope })), 200);
    } catch (cause) {
      if (cause instanceof MemberPaymentsUnavailableError)
        throw new ApiError(cause.message, "PAYMENT_UNAVAILABLE", 503);
      throw cause;
    }
  },
  rejectInvalidScopeParams,
);
