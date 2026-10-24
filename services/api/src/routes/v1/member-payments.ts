import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getMemberPaymentsPage, MemberPaymentsUnavailableError } from "@playa-os/portal-data/payments/member-page";

import { ApiError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const text = z.string().nullable();
const pageSchema = z
  .object({
    year: z.number().int(),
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
  summary: "Read the acting member's active-year dues and payment history",
  security: [{ apiKey: [], memberToken: [] }],
  responses: {
    200: { description: "Own payment overview", content: { "application/json": { schema: pageSchema } } },
    401: { description: "Member session required", content: { "application/json": { schema: error } } },
    403: { description: "Camp read scope required", content: { "application/json": { schema: error } } },
    429: rateLimit429(error),
    503: {
      description: "Active-year member payment information is unavailable",
      content: { "application/json": { schema: error } },
    },
  },
});
export const memberPaymentsRouter = new OpenAPIHono();
memberPaymentsRouter.use("*", ...withApiKeyAndMember());
memberPaymentsRouter.openapi(route, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { profileId } = requireMember(c);
  c.header("Cache-Control", "private, no-store");
  try {
    return c.json(pageSchema.parse(await getMemberPaymentsPage({ orgId, profileId })), 200);
  } catch (cause) {
    if (cause instanceof MemberPaymentsUnavailableError) throw new ApiError(cause.message, "PAYMENT_UNAVAILABLE", 503);
    throw cause;
  }
});
