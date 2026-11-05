import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  applyAdminPaymentOperation,
  exportMonarchPayments,
  getAdminPaymentSummary,
  getMemberPayments,
  getUnmatchedRefunds,
  requireFinanceProfile,
} from "@playa-os/portal-data/payments/admin";
import { getAdminPaymentsPage } from "@playa-os/portal-data/payments/admin-pages";
import type { Context } from "hono";

import { ApiError } from "../../lib/errors";
import {
  eventRequired409,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolveYearedEventScope,
} from "../../lib/event-scope";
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
        year: z.number().int().min(2000).max(2100).optional(),
      })
      .strict(),
    z
      .object({ action: z.literal("assign_fee"), memberId: id, feeTierId: id, feeType: z.enum(["base", "addon"]) })
      .strict(),
    z.object({ action: z.literal("refund"), paymentId: id }).strict(),
    z.object({ action: z.literal("link_refund"), refundEventId: id, paymentId: id }).strict(),
    z.object({ action: z.literal("nudge"), memberIds: z.array(id).max(500) }).strict(),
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
const scopedFailures = { ...failures, 409: eventRequired409 };
const SCOPE_NOTE =
  "Scope with `eventId` or `year` (ADR-132). With neither, the org's configured active camp year; 400 when none is configured. An unknown event is 404, and a year matching several events fails with 409 EVENT_REQUIRED.";
const operation = createRoute({
  ...common,
  method: "post",
  path: "/admin/payments/operations",
  summary: "Manage payments and payment reminders",
  request: { body: { required: true, content: { "application/json": { schema: AdminPaymentOperationSchema } } } },
  responses: { 200: { description: "Completed", content: { "application/json": { schema: result } } }, ...failures },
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
  return c.json(await paymentOperation(() => applyAdminPaymentOperation(orgId, actorId, c.req.valid("json"))), 200);
});
paymentsAdminRouter.openapi(unmatched, async (c) => {
  const { orgId } = await paymentOperation(() => authorize(c));
  return c.json(await paymentOperation(() => getUnmatchedRefunds(orgId)), 200);
});
paymentsAdminRouter.openapi(member, async (c) => {
  const { orgId } = await paymentOperation(() => authorize(c));
  return c.json(await paymentOperation(() => getMemberPayments(orgId, c.req.valid("param").id)), 200);
});
/** Resolve a finance read's scope after authorization, so an unauthorized caller learns nothing about events. */
async function readScope(orgId: string, params: { year?: number; eventId?: string }) {
  const scope = await resolveYearedEventScope(orgId, params);
  return scope.kind === "event" ? { year: scope.year, eventId: scope.event.id } : { year: scope.year };
}
paymentsAdminRouter.openapi(
  summary,
  async (c) => {
    const { orgId } = await paymentOperation(() => authorize(c));
    const scope = await readScope(orgId, c.req.valid("query"));
    return c.json(await paymentOperation(() => getAdminPaymentSummary(orgId, scope)), 200);
  },
  rejectInvalidScopeParams,
);
paymentsAdminRouter.openapi(
  csv,
  async (c) => {
    const { orgId } = await paymentOperation(() => authorize(c));
    const { from, to, ...scopeParams } = c.req.valid("query");
    const scope = await readScope(orgId, scopeParams);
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
    const scope = await readScope(orgId, c.req.valid("query"));
    return c.json(await paymentOperation(() => getAdminPaymentsPage(orgId, scope)), 200);
  },
  rejectInvalidScopeParams,
);
