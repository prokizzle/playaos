import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { db, getProfileById, organizations } from "@playa-os/db";
import { eq } from "drizzle-orm";

import { requireApiScope } from "../../middleware/api-key-auth.js";
import { withApiKey } from "../../middleware/with-api-key.js";

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("PaymentsError");

const PaymentPageResponseSchema = z
  .object({
    provider: z.enum(["givebutter", "crowded"]),
    url: z.string().url(),
    modalSupported: z.boolean(),
  })
  .openapi("PaymentPageResponse");

const paymentPageRoute = createRoute({
  method: "post",
  path: "/payments/page",
  tags: ["Payments"],
  summary: "Get a pre-identified payment page URL for a member",
  security: [{ apiKey: [] }],
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z.object({
            memberId: z.string().uuid().openapi({ description: "Profile ID of the member to pre-identify" }),
            duesCollectionId: z
              .string()
              .uuid()
              .optional()
              .openapi({ description: "Scope to a specific dues collection" }),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      content: { "application/json": { schema: PaymentPageResponseSchema } },
      description: "Payment page URL with member identifier embedded",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Member not found" },
    422: { content: { "application/json": { schema: ErrorSchema } }, description: "No payment provider configured" },
    429: { content: { "application/json": { schema: ErrorSchema } }, description: "Rate limit exceeded" },
  },
});

export const paymentsRouter = new OpenAPIHono();

paymentsRouter.use("*", ...withApiKey());

paymentsRouter.openapi(paymentPageRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { memberId } = c.req.valid("json");

  const org = await db.query.organizations.findFirst({
    columns: { financialProvider: true },
    where: eq(organizations.id, orgId),
  });

  if (!org?.financialProvider) {
    return c.json({ error: "No payment provider configured for this organization", code: "NO_PROVIDER" }, 422);
  }

  const member = await getProfileById(memberId, orgId);
  if (!member) {
    return c.json({ error: "Member not found", code: "NOT_FOUND" }, 404);
  }

  if (org.financialProvider === "crowded") {
    const baseUrl = process.env.CROWDED_PAYMENT_URL;
    if (!baseUrl) return c.json({ error: "CROWDED_PAYMENT_URL not configured", code: "MISSING_CONFIG" }, 422);
    const url = new URL(baseUrl);
    url.searchParams.set("external_reference", member.id);
    return c.json({ provider: "crowded" as const, url: url.toString(), modalSupported: false }, 200);
  }

  if (org.financialProvider === "givebutter") {
    const baseUrl = process.env.GIVEBUTTER_PAGE_URL;
    if (!baseUrl) return c.json({ error: "GIVEBUTTER_PAGE_URL not configured", code: "MISSING_CONFIG" }, 422);
    const url = new URL(baseUrl);
    url.searchParams.set("utm_source", "playaos");
    url.searchParams.set("playaos_member", member.id);
    return c.json({ provider: "givebutter" as const, url: url.toString(), modalSupported: true }, 200);
  }

  return c.json({ error: "Unsupported payment provider", code: "UNSUPPORTED_PROVIDER" }, 422);
});
