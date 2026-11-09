import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { dbAdmin } from "@playa-os/db/client";
import { feeTiers } from "@playa-os/db/schema";
import {
  applyAdminPaymentOperation,
  exportMonarchPayments,
  getAdminPaymentSummary,
  getMemberPayments,
  getUnmatchedRefunds,
  requireFinanceProfile,
} from "@playa-os/portal-data/payments/admin";
import { getAdminPaymentsPage } from "@playa-os/portal-data/payments/admin-pages";
import { and, eq } from "drizzle-orm";
import type { Context } from "hono";

import { ApiError } from "../../lib/errors";
import {
  eventReadOnlyOrForbidden403,
  eventRequiredOrConflict409,
  eventScopeBody,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolvePaymentScope,
  resolvePaymentWriteScope,
} from "../../lib/event-scope";
import { assertRowEventWritable } from "../../lib/event-writable";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const id = z.string().uuid();
export const AdminPaymentOperationSchema = z
  .discriminatedUnion("action", [
    z
      .object({
        action: z.literal("manual_payment"),
        payerId: id,
        paidForUserId: id.nullable().optional(),
        amount: z.number().positive().max(99999999.99),
        method: z.string().trim().min(1).max(100),
        notes: z.string().max(5000).optional(),
        ...eventScopeBody,
      })
      .strict(),
    z
      .object({
        action: z.literal("assign_fee"),
        memberId: id,
        feeTierId: id,
        feeType: z.enum(["base", "addon"]),
        ...eventScopeBody,
      })
      .strict(),
    z.object({ action: z.literal("refund"), paymentId: id }).strict(),
    z.object({ action: z.literal("link_refund"), refundEventId: id, paymentId: id }).strict(),
    z.object({ action: z.literal("nudge"), memberIds: z.array(id).max(500), ...eventScopeBody }).strict(),
  ])
  .openapi("AdminPaymentOperation");
const result = z
  .object({
    success: z.literal(true),
    paymentId: id.optional(),
    sent: z.number().optional(),
    failed: z.number().optional(),
  })
  .openapi("AdminPaymentOperationResult");
const error = z.object({ error: z.string(), code: z.string() });
const failures = {
  400: { description: "Invalid operation", content: { "application/json": { schema: error } } },
  401: { description: "Unauthorized", content: { "application/json": { schema: error } } },
  403: { description: "Finance access required", content: { "application/json": { schema: error } } },
  404: { description: "Not found", content: { "application/json": { schema: error } } },
  409: { description: "Conflict", content: { "application/json": { schema: error } } },
  429: rateLimit429(error),
};
const common = { tags: ["Payments"], security: [{ apiKey: [], memberToken: [] }] };
const scopedFailures = { ...failures, 409: eventRequiredOrConflict409(error, "Conflict") };
const SCOPE_NOTE =
  "Scope with `eventId` or `year` (ADR-132). With neither, the org's configured active camp year; 400 when none is configured. An unknown event is 404, and a year matching several events fails with 409 EVENT_REQUIRED.";
const operation = createRoute({
  ...common,
  method: "post",
  path: "/admin/payments/operations",
  summary: "Manage payments and payment reminders",
  description: `\`manual_payment\` and \`nudge\` are scoped with \`eventId\` or \`year\` (ADR-132). With neither, the org's configured active camp year; 400 when none is configured. An unknown event is 404, and a year matching several events fails with 409 EVENT_REQUIRED. On an event, a manual payment's dues line carries the event and its recipient must participate in it (400 otherwise); a reminder goes to the event's participants with a balance in \`event_user_payment_status\`. \`assign_fee\` takes its scope from the fee tier: an event tier is assigned for its event (the member must participate), an annual tier for its year; \`eventId\`/\`year\`, when sent, must agree with the tier (400). \`refund\` and \`link_refund\` act on an org-wide payment and take no scope. On an archived event, \`assign_fee\` (a new charge) and \`nudge\` are refused with 403 EVENT_READ_ONLY; \`manual_payment\`, \`refund\` and \`link_refund\` are reconciliation and stay allowed.`,
  request: { body: { required: true, content: { "application/json": { schema: AdminPaymentOperationSchema } } } },
  responses: {
    200: { description: "Completed", content: { "application/json": { schema: result } } },
    ...scopedFailures,
    403: eventReadOnlyOrForbidden403(error, "Finance access required"),
  },
});
const unmatched = createRoute({
  ...common,
  method: "get",
  path: "/admin/payments/unmatched-refunds",
  summary: "List unmatched verified provider refunds",
  responses: {
    200: {
      description: "Refund inbox",
      content: {
        "application/json": {
          schema: z.array(
            z.object({
              id,
              amount: z.string(),
              method: z.string().nullable(),
              reason: z.string().nullable(),
              refundedAt: z.string(),
              givebutterRefundId: z.string(),
            }),
          ),
        },
      },
    },
    ...failures,
  },
});
const member = createRoute({
  ...common,
  method: "get",
  path: "/admin/payments/member/{id}",
  summary: "List succeeded member payments",
  request: { params: z.object({ id }) },
  responses: {
    200: {
      description: "Member payments",
      content: {
        "application/json": {
          schema: z.array(
            z.object({
              id,
              amount: z.string(),
              paymentStatus: z.string().nullable(),
              paymentDate: z.string().nullable(),
              paymentMethod: z.string().nullable(),
            }),
          ),
        },
      },
    },
    ...failures,
  },
});
const summary = createRoute({
  ...common,
  method: "get",
  path: "/admin/payments/summary",
  summary: "Summarize payment balances for an event or year",
  description: `Owed, paid and balance totals with paid/partial/unpaid counts. An event totals its participants from \`event_user_payment_status\`; a year reads \`user_payment_status\`. ${SCOPE_NOTE}`,
  request: { query: z.object(eventScopeQuery) },
  responses: {
    200: {
      description: "Summary",
      content: {
        "application/json": {
          schema: z.object({
            totalUsers: z.number(),
            totalOwed: z.number(),
            totalPaid: z.number(),
            totalBalance: z.number(),
            paidCount: z.number(),
            partialCount: z.number(),
            unpaidCount: z.number(),
          }),
        },
      },
    },
    ...scopedFailures,
  },
});
const csv = createRoute({
  ...common,
  method: "get",
  path: "/admin/payments/export",
  summary: "Export payments for Monarch",
  description: `CSV of succeeded payments. A year exports payment roots dated from \`from\` (default January 1 of the year) to \`to\` (default today). An event exports its own dues lines, one row per line total since a payment can cover several events, bounded by \`from\`/\`to\` only when sent. ${SCOPE_NOTE}`,
  request: {
    query: z.object({ from: z.string().date().optional(), to: z.string().date().optional(), ...eventScopeQuery }),
  },
  responses: {
    200: { description: "CSV", content: { "application/json": { schema: z.object({ csv: z.string() }) } } },
    ...scopedFailures,
  },
});
async function authorize(c: Context, write = false) {
  const { orgId } = requireApiScope(c, write ? "members:write" : "members:read");
  const member = requireMember(c);
  await requireFinanceProfile(orgId, member.profileId);
  return { orgId, actorId: member.profileId };
}
export async function paymentOperation<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    const code = error instanceof Error && "code" in error ? String(error.code) : "";
    if (["CONFLICT", "FORBIDDEN", "NOT_FOUND", "VALIDATION"].includes(code))
      throw new ApiError(
        error instanceof Error ? error.message : "Payment operation failed",
        code as "CONFLICT" | "FORBIDDEN" | "NOT_FOUND" | "VALIDATION",
        { CONFLICT: 409, FORBIDDEN: 403, NOT_FOUND: 404, VALIDATION: 400 }[code] ?? 500,
      );
    throw error;
  }
}
export const paymentsAdminRouter = new OpenAPIHono();
paymentsAdminRouter.use("*", ...withApiKeyAndMember());
paymentsAdminRouter.openapi(operation, async (c) => {
  const { orgId, actorId } = await paymentOperation(() => authorize(c, true));
  const body = c.req.valid("json");
  const scope = await operationScope(orgId, body);
  await assertOperationWritable(orgId, body);
  return c.json(await paymentOperation(() => applyAdminPaymentOperation(orgId, actorId, body, scope)), 200);
});

/**
 * Resolve an operation's scope after authorization. A payment or reminder always needs one (the
 * configured active year when none is sent); a fee assignment only checks one that was sent.
 */
async function operationScope(orgId: string, body: z.infer<typeof AdminPaymentOperationSchema>) {
  // A reminder is not reconciliation: write access refuses an archived event (ADR-128/132). It sends
  // email rather than holding one database write, so this fast-fail is its only archived check.
  if (body.action === "nudge") return resolvePaymentWriteScope(orgId, body, { access: "write" });
  if (body.action === "manual_payment") return resolvePaymentWriteScope(orgId, body);
  if (body.action === "assign_fee" && (body.year !== undefined || body.eventId !== undefined))
    return resolvePaymentWriteScope(orgId, body);
  return undefined;
}

/**
 * Refuse a fee assignment (a new charge, not reconciliation) on an archived event (ADR-128/132),
 * checking its fee tier's event, since the tier owns that scope. A reminder is refused by its
 * write-access scope instead (`operationScope`). A manual payment, refund and refund link stay
 * allowed. A missing tier passes and stays the operation's own 404. A pre-check on `dbAdmin`, not a
 * lock.
 */
async function assertOperationWritable(
  orgId: string,
  body: z.infer<typeof AdminPaymentOperationSchema>,
): Promise<void> {
  if (body.action !== "assign_fee") return;
  const [tier] = await dbAdmin
    .select({ eventId: feeTiers.eventId })
    .from(feeTiers)
    .where(and(eq(feeTiers.orgId, orgId), eq(feeTiers.id, body.feeTierId)))
    .limit(1);
  if (tier) await assertRowEventWritable(dbAdmin, orgId, tier.eventId);
}
paymentsAdminRouter.openapi(unmatched, async (c) => {
  const { orgId } = await paymentOperation(() => authorize(c));
  return c.json(await paymentOperation(() => getUnmatchedRefunds(orgId)), 200);
});
paymentsAdminRouter.openapi(member, async (c) => {
  const { orgId } = await paymentOperation(() => authorize(c));
  return c.json(await paymentOperation(() => getMemberPayments(orgId, c.req.valid("param").id)), 200);
});
paymentsAdminRouter.openapi(
  summary,
  async (c) => {
    const { orgId } = await paymentOperation(() => authorize(c));
    const scope = await resolvePaymentScope(orgId, c.req.valid("query"));
    return c.json(await paymentOperation(() => getAdminPaymentSummary(orgId, scope)), 200);
  },
  rejectInvalidScopeParams,
);
paymentsAdminRouter.openapi(
  csv,
  async (c) => {
    const { orgId } = await paymentOperation(() => authorize(c));
    const { from, to, ...scopeParams } = c.req.valid("query");
    const scope = await resolvePaymentScope(orgId, scopeParams);
    return c.json(await paymentOperation(() => exportMonarchPayments(orgId, scope, { from, to })), 200);
  },
  rejectInvalidScopeParams,
);

const paymentPage = createRoute({
  ...common,
  method: "get",
  path: "/admin/payments/page",
  summary: "Finance dashboard transactions and refund candidates",
  description: `Dues lines (excluding \`other\`), per-tier totals, unmatched refunds and payment candidates. An event lists its own dues lines and \`event_dues_summary\` totals and offers only its participants for a manual payment; a year reads that year. Unmatched refunds are org-wide either way. ${SCOPE_NOTE}`,
  request: { query: z.object(eventScopeQuery) },
  responses: {
    200: {
      description: "Dashboard data",
      content: {
        "application/json": {
          schema: z.object({
            year: z.number(),
            eventId: id.nullable().openapi({ description: "The event read, or null on the annual path" }),
            transactions: z.array(
              z.object({
                id,
                userId: id.nullable(),
                date: z.string().nullable(),
                createdAt: z.string().nullable(),
                memberName: z.string(),
                memberEmail: z.string(),
                description: z.string().nullable(),
                duesType: z.string().nullable(),
                amount: z.number(),
                paymentMethod: z.string(),
                status: z.string(),
                paidByName: z.string().nullable(),
                paymentId: id.nullable(),
              }),
            ),
            typeBreakdown: z.array(
              z.object({ duesType: z.string().nullable(), type: z.string(), count: z.number(), total: z.number() }),
            ),
            unmatchedRefunds: z.array(
              z.object({
                id,
                amount: z.string(),
                method: z.string().nullable(),
                reason: z.string().nullable(),
                refundedAt: z.string(),
                givebutterRefundId: z.string(),
              }),
            ),
            membersForPayment: z.array(z.object({ id, name: z.string(), email: z.string(), balance: z.number() })),
            membersForRefund: z.array(z.object({ id, name: z.string(), email: z.string() })),
          }),
        },
      },
    },
    ...scopedFailures,
  },
});
paymentsAdminRouter.openapi(
  paymentPage,
  async (c) => {
    const { orgId } = await paymentOperation(() => authorize(c));
    const scope = await resolvePaymentScope(orgId, c.req.valid("query"));
    return c.json(await paymentOperation(() => getAdminPaymentsPage(orgId, scope)), 200);
  },
  rejectInvalidScopeParams,
);
