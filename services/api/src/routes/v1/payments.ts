import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  db,
  getPaymentById,
  getProfileById,
  listPaymentLedger,
  organizations,
  type PaymentLedgerType,
} from "@playa-os/db";
import { eq } from "drizzle-orm";

import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";

// NOTE: there is no dedicated `payments:read` scope in API_KEY_SCOPES, so the
// read-only ledger endpoints reuse `members:read` (payments are member-facing).
// If a payments-specific scope is added later, swap the requireApiScope() call.

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("PaymentsError");

const PaymentSchema = z
  .object({
    id: z.string(),
    memberId: z.string().nullable(),
    amount: z.string(),
    type: z.enum(["dues", "payment"]),
    provider: z.enum(["givebutter", "crowded"]).nullable(),
    status: z.string().nullable(),
    timestamp: z.string().nullable(),
  })
  .openapi("Payment");

const ledgerRoute = createRoute({
  method: "get",
  path: "/payments",
  tags: ["Payments"],
  summary: "List the consolidated payment ledger",
  description:
    "Read-only ledger of payments for the camp, newest first. Filter by type (dues|payment), member, and an effective-timestamp range. The effective timestamp is the payment date, falling back to the created date when unset.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      type: z.enum(["dues", "payment"]).optional().openapi({ description: "Filter by ledger type" }),
      memberId: z.string().uuid().optional().openapi({ description: "Filter by member profile id" }),
      from: z
        .string()
        .datetime({ offset: true })
        .optional()
        .openapi({ description: "Inclusive lower bound on the effective timestamp (ISO 8601)" }),
      to: z
        .string()
        .datetime({ offset: true })
        .optional()
        .openapi({ description: "Inclusive upper bound on the effective timestamp (ISO 8601)" }),
      limit: z.coerce.number().int().min(1).max(100).optional().openapi({ description: "Max rows (default 50)" }),
      offset: z.coerce.number().int().min(0).optional().openapi({ description: "Rows to skip (default 0)" }),
    }),
  },
  responses: {
    200: { content: { "application/json": { schema: z.array(PaymentSchema) } }, description: "Payment ledger" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: { content: { "application/json": { schema: ErrorSchema } }, description: "Rate limit exceeded" },
  },
});

const getPaymentRoute = createRoute({
  method: "get",
  path: "/payments/{id}",
  tags: ["Payments"],
  summary: "Get a single payment",
  security: [{ apiKey: [] }],
  request: {
    params: z.object({ id: z.string().uuid().openapi({ description: "Payment id (uuid)" }) }),
  },
  responses: {
    200: { content: { "application/json": { schema: PaymentSchema } }, description: "Payment detail" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Payment not found" },
    429: { content: { "application/json": { schema: ErrorSchema } }, description: "Rate limit exceeded" },
  },
});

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

function buildCrowdedPaymentUrl(baseUrl: string, memberId: string): string {
  const url = new URL(baseUrl);
  url.searchParams.set("external_reference", memberId);
  return url.toString();
}

function buildGivebutterPaymentUrl(baseUrl: string, memberId: string): string {
  const url = new URL(baseUrl);
  url.searchParams.set("utm_source", "playaos");
  url.searchParams.set("playaos_member", memberId);
  return url.toString();
}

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
    return c.json(
      { provider: "crowded" as const, url: buildCrowdedPaymentUrl(baseUrl, member.id), modalSupported: false },
      200,
    );
  }

  if (org.financialProvider === "givebutter") {
    const baseUrl = process.env.GIVEBUTTER_PAGE_URL;
    if (!baseUrl) return c.json({ error: "GIVEBUTTER_PAGE_URL not configured", code: "MISSING_CONFIG" }, 422);
    return c.json(
      { provider: "givebutter" as const, url: buildGivebutterPaymentUrl(baseUrl, member.id), modalSupported: true },
      200,
    );
  }

  return c.json({ error: "Unsupported payment provider", code: "UNSUPPORTED_PROVIDER" }, 422);
});

type PaymentRow = Awaited<ReturnType<typeof getPaymentById>>;

function serializePayment(p: NonNullable<PaymentRow>) {
  // Derive the response shape from the real columns. `type` reflects whether
  // the row is tied to a dues collection; `provider` is inferred from which
  // provider-id column is populated (Givebutter vs Crowded).
  const type: PaymentLedgerType = p.duesCollectionId ? "dues" : "payment";
  let provider: "givebutter" | "crowded" | null = null;
  if (p.givebutterTransactionId) provider = "givebutter";
  else if (p.crowdedIntentId ?? p.crowdedPaymentId) provider = "crowded";

  return {
    id: p.id,
    memberId: p.userId,
    amount: p.amount,
    type,
    provider,
    status: p.paymentStatus,
    timestamp: p.paymentDate ?? p.createdAt,
  };
}

paymentsRouter.openapi(ledgerRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { type, memberId, from, to, limit, offset } = c.req.valid("query");
  const rows = await listPaymentLedger(orgId, { type, memberId, from, to, limit, offset });
  return c.json(rows.map(serializePayment), 200);
});

paymentsRouter.openapi(getPaymentRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { id } = c.req.valid("param");
  const payment = await getPaymentById(id, orgId);
  if (!payment) {
    return c.json({ error: "Payment not found", code: "NOT_FOUND" }, 404);
  }
  return c.json(serializePayment(payment), 200);
});
