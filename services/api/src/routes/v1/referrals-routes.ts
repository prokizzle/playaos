import { createRoute, z } from "@hono/zod-openapi";

import { ReferralErrorSchema, ReferralSchema } from "./referrals-schemas";
import { rateLimit429 } from "./shared/rate-limit-response";

export const createReferralRoute = createRoute({
  method: "post",
  path: "/members/referrals",
  tags: ["Referrals"],
  summary: "Create a member referral",
  description:
    "A member refers a prospective member by email. Requires a member token; memberId defaults to the caller and must be their own profile unless the caller is an admin.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            memberId: z.string().uuid().optional().openapi({
              description: "Referring member profile id (defaults to the acting member; required for admin callers)",
            }),
            referredEmail: z.string().trim().email().openapi({ description: "Email of the referred prospect" }),
            referredName: z
              .string()
              .trim()
              .nullish()
              .openapi({ description: "Optional name of the referred prospect" }),
          }),
        },
      },
    },
  },
  responses: {
    201: { content: { "application/json": { schema: ReferralSchema } }, description: "Created referral" },
    400: { content: { "application/json": { schema: ReferralErrorSchema } }, description: "Invalid request" },
    401: { content: { "application/json": { schema: ReferralErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ReferralErrorSchema } }, description: "Insufficient scope" },
    404: {
      content: { "application/json": { schema: ReferralErrorSchema } },
      description: "Referring member not found in org",
    },
    429: rateLimit429(ReferralErrorSchema),
  },
});

export const listReferralsRoute = createRoute({
  method: "get",
  path: "/referrals",
  tags: ["Referrals"],
  summary: "List referrals",
  description:
    "Newest first. Requires a member token; a non-admin member sees only the referrals they made, an admin sees every referral in the org.",
  security: [{ apiKey: [], memberToken: [] }],
  responses: {
    200: { content: { "application/json": { schema: z.array(ReferralSchema) } }, description: "List of referrals" },
    401: { content: { "application/json": { schema: ReferralErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ReferralErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ReferralErrorSchema),
  },
});

export const getReferralRoute = createRoute({
  method: "get",
  path: "/referrals/{id}",
  tags: ["Referrals"],
  summary: "Get a referral",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ id: z.string().uuid().openapi({ description: "Referral id (uuid)" }) }),
  },
  responses: {
    200: { content: { "application/json": { schema: ReferralSchema } }, description: "Referral" },
    400: { content: { "application/json": { schema: ReferralErrorSchema } }, description: "Invalid request" },
    401: { content: { "application/json": { schema: ReferralErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ReferralErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ReferralErrorSchema } }, description: "Referral not found" },
    429: rateLimit429(ReferralErrorSchema),
  },
});
