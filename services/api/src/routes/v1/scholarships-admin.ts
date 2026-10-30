import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { requireFinanceProfile } from "@playa-os/portal-data/payments/admin";
import { getAdminScholarshipsPage } from "@playa-os/portal-data/payments/admin-pages";
import { getScholarshipStats, refreshScholarshipProviderState } from "@playa-os/portal-data/scholarships/admin-read";

import { requireApiScope } from "../../middleware/api-key-auth";
import { requireMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { paymentOperation } from "./payments-admin";
import { rateLimit429 } from "./shared/rate-limit-response";

const error = z.object({ error: z.string(), code: z.string() });
const failures = {
  400: { description: "Invalid request", content: { "application/json": { schema: error } } },
  401: { description: "Unauthorized", content: { "application/json": { schema: error } } },
  403: { description: "Forbidden", content: { "application/json": { schema: error } } },
  404: { description: "Not found", content: { "application/json": { schema: error } } },
  409: { description: "Provider not configured", content: { "application/json": { schema: error } } },
  429: rateLimit429(error),
};
const common = { tags: ["Scholarships"], security: [{ apiKey: [], memberToken: [] }] };
const stats = createRoute({
  ...common,
  method: "get",
  path: "/scholarships/stats",
  summary: "Scholarship totals for a camp year",
  request: {
    query: z.object({
      year: z.coerce.number().int().min(2000).max(2100).optional(),
      eventId: z.string().uuid().optional(),
    }),
  },
  responses: {
    200: {
      description: "Totals",
      content: {
        "application/json": {
          schema: z.object({
            totalAssigned: z.number(),
            totalUsed: z.number(),
            totalExpired: z.number(),
            totalAmount: z.number(),
            usedAmount: z.number(),
          }),
        },
      },
    },
    ...failures,
  },
});
const refresh = createRoute({
  ...common,
  method: "post",
  path: "/scholarships/{id}/refresh",
  summary: "Refresh linked Givebutter code state",
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: {
    200: {
      description: "Provider state",
      content: {
        "application/json": { schema: z.object({ givebutterActive: z.boolean(), givebutterUsed: z.number() }) },
      },
    },
    ...failures,
  },
});
export const scholarshipsAdminRouter = new OpenAPIHono();
scholarshipsAdminRouter.use("*", ...withApiKeyAndMember());
scholarshipsAdminRouter.openapi(stats, async (c) => {
  const { orgId } = requireApiScope(c, "scholarships:read");
  const member = requireMember(c);
  await paymentOperation(() => requireFinanceProfile(orgId, member.profileId));
  return c.json(
    await paymentOperation(() => getScholarshipStats(orgId, c.req.valid("query").year, c.req.valid("query").eventId)),
    200,
  );
});
scholarshipsAdminRouter.openapi(refresh, async (c) => {
  const { orgId } = requireApiScope(c, "scholarships:write");
  const member = requireMember(c);
  await paymentOperation(() => requireFinanceProfile(orgId, member.profileId));
  return c.json(await paymentOperation(() => refreshScholarshipProviderState(orgId, c.req.valid("param").id)), 200);
});

const profile = z.object({ id: z.string(), name: z.string().nullable(), email: z.string().nullable() });
const page = createRoute({
  ...common,
  method: "get",
  path: "/scholarships/admin-page",
  summary: "Scholarships, eligible members, and applied discounts",
  request: {
    query: z.object({
      year: z.coerce.number().int().min(2000).max(2100).optional(),
      eventId: z.string().uuid().optional(),
    }),
  },
  responses: {
    200: {
      description: "Scholarship dashboard",
      content: {
        "application/json": {
          schema: z.object({
            year: z.number(),
            scholarships: z.array(
              z.object({
                id: z.string(),
                userId: z.string(),
                eventId: z.string().nullable(),
                promoCode: z.string(),
                discountAmount: z.string(),
                reason: z.string().nullable(),
                status: z.enum(["assigned", "used", "expired"]),
                year: z.number().nullable(),
                usedAt: z.string().nullable(),
                createdAt: z.string().nullable(),
                profile: profile.nullable(),
              }),
            ),
            availableMembers: z.array(profile),
            usersWithSucceededPayment: z.array(z.string()),
            paymentLookupErrorMessage: z.string().nullable(),
            discountsApplied: z.array(
              z.object({
                id: z.string(),
                discount: z.string().nullable(),
                description: z.string().nullable(),
                createdAt: z.string().nullable(),
                profile: profile.nullable(),
              }),
            ),
            stats: z.object({
              totalAssigned: z.number(),
              totalUsed: z.number(),
              totalExpired: z.number(),
              totalAmount: z.number(),
              usedAmount: z.number(),
            }),
          }),
        },
      },
    },
    ...failures,
  },
});
scholarshipsAdminRouter.openapi(page, async (c) => {
  const { orgId } = requireApiScope(c, "scholarships:read");
  const member = requireMember(c);
  await paymentOperation(() => requireFinanceProfile(orgId, member.profileId));
  return c.json(
    await paymentOperation(() =>
      getAdminScholarshipsPage(orgId, c.req.valid("query").year, c.req.valid("query").eventId),
    ),
    200,
  );
});
