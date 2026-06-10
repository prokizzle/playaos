import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { createReferral, getReferralById, listReferrals } from "@playa-os/db";

import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";

// NOTE: there is no dedicated `referrals:*` scope in API_KEY_SCOPES, so the
// referral endpoints reuse `members:read` / `members:write` (referrals are
// member-facing resources). If referral-specific scopes are added later, swap
// the requireApiScope() calls here.

const ReferralSchema = z
  .object({
    id: z.string().uuid(),
    referrerId: z.string().uuid().openapi({ description: "Referring member profile id" }),
    referredEmail: z.string(),
    referredName: z.string().nullable(),
    status: z.enum(["pending", "joined", "declined"]).openapi({ description: "Referral lifecycle status" }),
    createdAt: z.string().openapi({ description: "ISO timestamp the referral was created" }),
    orgId: z.string().uuid(),
  })
  .openapi("Referral");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("ReferralError");

const rateLimit429 = {
  content: { "application/json": { schema: ErrorSchema } },
  description:
    "Rate limit exceeded — see Retry-After header for backoff seconds and X-RateLimit-{Limit,Remaining} for current quota",
} as const;

const createReferralRoute = createRoute({
  method: "post",
  path: "/members/referrals",
  tags: ["Referrals"],
  summary: "Create a member referral",
  description:
    "A member refers a prospective member by email. API-key auth is org-scoped, so the referring member is passed as memberId in the body.",
  security: [{ apiKey: [] }],
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            memberId: z.string().uuid().openapi({ description: "Referring member profile id" }),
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
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid request" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Referring member not found in org" },
    429: rateLimit429,
  },
});

const listRoute = createRoute({
  method: "get",
  path: "/referrals",
  tags: ["Referrals"],
  summary: "List referrals",
  description: "Returns all referrals for the org, newest first.",
  security: [{ apiKey: [] }],
  responses: {
    200: { content: { "application/json": { schema: z.array(ReferralSchema) } }, description: "List of referrals" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429,
  },
});

const getRoute = createRoute({
  method: "get",
  path: "/referrals/{id}",
  tags: ["Referrals"],
  summary: "Get a referral",
  security: [{ apiKey: [] }],
  request: {
    params: z.object({ id: z.string().uuid().openapi({ description: "Referral id (uuid)" }) }),
  },
  responses: {
    200: { content: { "application/json": { schema: ReferralSchema } }, description: "Referral" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid request" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Referral not found" },
    429: rateLimit429,
  },
});

type ReferralRow = Awaited<ReturnType<typeof getReferralById>>;

function serializeReferral(r: NonNullable<ReferralRow>): z.infer<typeof ReferralSchema> {
  return {
    id: r.id,
    referrerId: r.referrerId,
    referredEmail: r.referredEmail,
    referredName: r.referredName,
    status: r.status as z.infer<typeof ReferralSchema>["status"],
    createdAt: r.createdAt,
    orgId: r.orgId,
  };
}

export const referralsRouter = new OpenAPIHono();

referralsRouter.use("*", ...withApiKey());

referralsRouter.openapi(createReferralRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const body = c.req.valid("json");
  const referral = await createReferral(orgId, {
    referrerId: body.memberId,
    referredEmail: body.referredEmail,
    referredName: body.referredName ?? null,
  });
  if (!referral) {
    return c.json({ error: "Referring member not found in org", code: "NOT_FOUND" }, 404);
  }
  return c.json(serializeReferral(referral), 201);
});

referralsRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const rows = await listReferrals(orgId);
  return c.json(rows.map(serializeReferral), 200);
});

referralsRouter.openapi(getRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { id } = c.req.valid("param");
  const referral = await getReferralById(id, orgId);
  if (!referral) {
    return c.json({ error: "Referral not found", code: "NOT_FOUND" }, 404);
  }
  return c.json(serializeReferral(referral), 200);
});
