"use server";

import { dbAdmin } from "@playa-os/db/client";
import {
  discountCodeEvents,
  discountsApplied,
  duesPayments,
  eventParticipations,
  feeAssignments,
  feeTiers,
  payments,
  profiles,
  userPaymentStatus,
} from "@playa-os/db/schema";
import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { profileHasAdminRole } from "@playa-os/portal-auth/roles";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { buildRefundablePaymentOptions } from "@playa-os/portal-data/billing/refund-ledger";
import { GivebutterClient } from "@playa-os/portal-data/givebutter/client";
import { getGivebutterSecrets } from "@playa-os/portal-data/givebutter/credentials";
import { requireVerifiedGivebutterRefund } from "@playa-os/portal-data/givebutter/verify-refund";
import { applyAdminPaymentOperation } from "@playa-os/portal-data/payments/admin";
import { applyProfileLifecycle } from "@playa-os/portal-data/payments/dues-scope";
import { lockMemberRefund } from "@playa-os/portal-data/payments/refund-locks";
import { voidManualPayment as voidManualPaymentWrite } from "@playa-os/portal-data/payments/void-payment";
import { invalidate } from "@playa-os/portal-infra/cache";
import { isUniqueViolation } from "@playa-os/portal-infra/db/errors";
import { ConflictError, ForbiddenError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { logError, logInfo } from "@playa-os/portal-infra/errors/logger";
import { and, asc, eq, gte, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";

import {
  requireFinancePaymentsScope,
  requireFinanceReconciliationScope,
  toPaymentScope,
} from "@/lib/finance-payments-scope";

import { duesLinesInScope } from "./dues-lines-scope";

/**
 * Admin layout gate + finance sub-role, for the actions that are not scoped to a rendered event
 * (the summary and the Monarch export). Scoped actions use lib/finance-payments-scope.
 */
async function requireFinanceAdmin(message: string) {
  const ctx = await requireAdminContext();
  const profile = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.id, ctx.profileId), eq(profiles.orgId, ctx.orgId)),
    columns: { role: true, adminRoles: true, isDeveloper: true },
  });
  if (!profile || !profileHasAdminRole(profile, "finance")) {
    throw new ForbiddenError(message);
  }
  return ctx;
}

/**
 * Record a manual payment in the ledger the page rendered (ADR-132): the event's, or the year's
 * annual ledger. Reconciliation, so an archived event stays open. The portal-data writer refuses a
 * recipient who does not take part in the event and activates an approved member once paid.
 */
export async function recordManualPayment(scopeToken: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, scope } = await requireFinanceReconciliationScope(scopeToken);

      // Validate inputs before parsing — bare parseFloat on a missing input
      // becomes NaN, and NaN.toString() inserts the literal "NaN" into a
      // numeric column. Same risk for method / payer.
      const recordPaymentSchema = z.object({
        user_id: z.string().min(1, "Payer id is required"),
        paid_for_user_id: z.string().nullish(),
        amount: z.coerce.number().positive("Amount must be greater than zero"),
        method: z.string().min(1, "Payment method is required"),
        notes: z.string().nullish(),
      });
      const parsed = recordPaymentSchema.safeParse({
        user_id: formData.get("user_id"),
        paid_for_user_id: formData.get("paid_for_user_id"),
        amount: formData.get("amount"),
        method: formData.get("method"),
        notes: formData.get("notes"),
      });
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues.map((i) => i.message).join("; "));
      }

      const payerId = parsed.data.user_id;
      const paidForUserId = parsed.data.paid_for_user_id || null;
      const { amount, method } = parsed.data;
      // The recipient is either the explicit paid_for user or the payer themselves
      const recipientId = paidForUserId || payerId;

      await applyAdminPaymentOperation(
        orgId,
        profileId,
        { action: "manual_payment", payerId, paidForUserId, amount, method, notes: parsed.data.notes ?? "" },
        toPaymentScope(scope),
      );

      invalidate.adminPayments();
      invalidate.adminProfiles();
      track(recipientId, EVENTS.MANUAL_PAYMENT_RECORDED, { amount, method });
    },
    { action: "recordManualPayment" },
  );
}

/**
 * Record a refund against a payment in the ledger the page rendered (ADR-132). Reconciliation, so
 * an archived event stays open: refunds routinely follow an event's end.
 */
export async function recordRefund(scopeToken: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, scope: rendered } = await requireFinanceReconciliationScope(scopeToken);

      // parseFloat used to accept "10abc" as 10 — mirror the zod-coerce shape
      // recordManualPayment uses so the ledger never gets a malformed amount.
      const refundSchema = z.object({
        member_id: z.string().min(1, "Member is required"),
        original_payment_id: z.string().min(1, "Original payment is required"),
        amount: z.coerce.number().positive("Amount must be greater than zero"),
        reason: z.string().trim().min(1, "Reason is required"),
        notes: z.string().nullish(),
      });
      const parsedRefund = refundSchema.safeParse({
        member_id: formData.get("member_id"),
        original_payment_id: formData.get("original_payment_id"),
        amount: formData.get("amount"),
        reason: formData.get("reason"),
        notes: formData.get("notes"),
      });
      if (!parsedRefund.success) {
        throw new ValidationError(parsedRefund.error.issues.map((i) => i.message).join("; "));
      }
      const memberId = parsedRefund.data.member_id;
      const originalPaymentId = parsedRefund.data.original_payment_id;
      const amount = parsedRefund.data.amount;
      const reason = parsedRefund.data.reason;
      const notes = parsedRefund.data.notes?.trim() ?? "";
      const revertStatusRaw = formData.get("revert_status");
      const revertStatus = revertStatusRaw === null ? true : String(revertStatusRaw) === "true";

      // Refunds act on the rendered scope's ledger: its event's lines, or its year's annual lines.
      const scope = toPaymentScope(rendered);
      const ledgerYear = scope.year;
      const scopeLines = duesLinesInScope(scope);

      // Scope the pre-flight lookup to this member's dues, not just the org. The transaction
      // below is what authoritatively decides refundability, but it runs after the Givebutter
      // call — so an org-owned payment belonging to a *different* member would otherwise spend
      // a Givebutter round-trip and could surface "issue the refund in Givebutter first"
      // instead of the accurate "not refundable for this member". The verification stays
      // outside the transaction on purpose: holding FOR UPDATE locks across a third-party
      // HTTP call (with its 429 backoff) is worse than the extra read.
      const [originalRow] = await dbAdmin
        .select({ givebutterTransactionId: payments.givebutterTransactionId })
        .from(payments)
        .innerJoin(
          duesPayments,
          and(
            eq(duesPayments.paymentId, payments.id),
            eq(duesPayments.userId, memberId),
            scopeLines,
            eq(duesPayments.orgId, orgId),
          ),
        )
        .where(and(eq(payments.id, originalPaymentId), eq(payments.orgId, orgId)))
        .limit(1);

      let paymentDate = new Date().toISOString();
      if (originalRow?.givebutterTransactionId) {
        const secrets = await getGivebutterSecrets(orgId);
        const client = secrets?.apiKey ? new GivebutterClient(secrets.apiKey) : null;
        const verified = await requireVerifiedGivebutterRefund(client, originalRow.givebutterTransactionId);
        if (!verified.skipped) {
          paymentDate = verified.refundedAt ?? paymentDate;
        }
      } else if (originalRow) {
        logInfo("Recording refund for a payment with no Givebutter transaction id", {
          action: "recordRefund",
          extra: { paymentId: originalPaymentId, orgId },
        });
      }

      await dbAdmin.transaction(async (tx) => {
        // Organization, the member's ledger rows, then the profile (`lockMemberRefund`): the same
        // payment-before-profile order as a Givebutter replay, and org first like an admin member
        // edit. It also verifies the member belongs to this org (playa-0i3qp.11.28).
        const memberStatus = await lockMemberRefund(tx, orgId, memberId, scope);
        if (!memberStatus) {
          throw new ForbiddenError("Member not found in this organization");
        }

        const payerProfiles = alias(profiles, "refund_payers");
        const refundLedgerRows = await tx
          .select({
            paymentId: payments.id,
            memberId: duesPayments.userId,
            description: duesPayments.description,
            total: duesPayments.total,
            paymentDate: payments.paymentDate,
            paymentMethod: payments.paymentMethod,
            paymentStatus: payments.paymentStatus,
            rawWebhookData: payments.rawWebhookData,
            payerName: payerProfiles.name,
          })
          .from(duesPayments)
          .innerJoin(payments, and(eq(duesPayments.paymentId, payments.id), eq(payments.orgId, orgId)))
          .leftJoin(payerProfiles, and(eq(payments.userId, payerProfiles.id), eq(payerProfiles.orgId, orgId)))
          .where(and(eq(duesPayments.userId, memberId), scopeLines, eq(duesPayments.orgId, orgId)));

        const originalPayment = buildRefundablePaymentOptions(refundLedgerRows).find(
          (option) => option.paymentId === originalPaymentId,
        );

        if (!originalPayment) {
          throw new ValidationError("Selected payment is not refundable for this member");
        }

        if (amount > originalPayment.remainingRefundable) {
          throw new ConflictError(
            `Refund amount exceeds the remaining refundable balance of $${originalPayment.remainingRefundable.toFixed(2)}`,
          );
        }

        const negativeAmount = -amount;

        // Insert a payment record with negative amount
        const [payment] = await tx
          .insert(payments)
          .values({
            userId: memberId,
            amount: negativeAmount.toString(),
            paymentMethod: "refund",
            paymentStatus: "succeeded",
            paymentDate,
            rawWebhookData: {
              manual: true,
              refund: true,
              member_id: memberId,
              original_payment_id: originalPaymentId,
              original_payment_amount: originalPayment.originalAmount.toFixed(2),
              reason,
              notes,
            },
            orgId,
          })
          .returning({ id: payments.id });

        if (!payment) {
          throw new Error("Failed to record refund");
        }

        // The refund line joins the original's ledger: the rendered event, or the annual year.
        await tx.insert(duesPayments).values({
          paymentId: payment.id,
          userId: memberId,
          description: notes ? `${reason}: ${notes}` : reason,
          itemType: "refund",
          price: negativeAmount.toString(),
          discount: "0",
          total: negativeAmount.toString(),
          quantity: 1,
          category: "base_dues",
          duesType: "base_dues",
          eventId: scope.eventId ?? null,
          year: scope.eventId ? null : ledgerYear,
          orgId,
        });

        // A refund demotes only when no paid active-year ledger remains: the member's membership
        // follows any paid ledger of the active year, so refunding one of two paid events keeps them
        // active. The admin confirms the demotion in the refund dialog (revert_status flag). A past
        // or archived ledger is refund-only (playa-0i3qp.11.3.16, .11.28).
        if (revertStatus) {
          await applyProfileLifecycle(tx, orgId, scope, { action: "recordRefund", memberId, to: "approved" });
        }
      });

      invalidate.adminPayments();
      invalidate.adminProfiles();
      track(memberId, EVENTS.REFUND_RECORDED, { amount, reason, revertStatus });
    },
    { action: "recordRefund" },
  );
}

/**
 * Void a manual payment recorded by mistake (a bounced check, marked paid in error) in the ledger the
 * page rendered (playa-0i3qp.11.78). Reconciliation, like recording or refunding it, so an archived
 * event stays open (ADR-132 carve-out). The writer reverses the whole remaining balance.
 */
export async function voidManualPayment(scopeToken: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, scope: rendered } = await requireFinanceReconciliationScope(scopeToken);
      const parsed = z
        .object({
          member_id: z.string().min(1, "Member is required"),
          payment_id: z.string().min(1, "Payment is required"),
          reason: z.string().trim().min(1, "Reason is required"),
          notes: z.string().nullish(),
          revert_status: z.enum(["true", "false"]).nullish(),
        })
        .safeParse({
          member_id: formData.get("member_id"),
          payment_id: formData.get("payment_id"),
          reason: formData.get("reason"),
          notes: formData.get("notes"),
          revert_status: formData.get("revert_status"),
        });
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues.map((i) => i.message).join("; "));
      }
      // As for a refund: an absent flag (member not active) leaves the gate's own rule to decide.
      const revertStatus = parsed.data.revert_status !== "false";
      const result = await voidManualPaymentWrite({
        orgId,
        actorProfileId: profileId,
        memberId: parsed.data.member_id,
        paymentId: parsed.data.payment_id,
        ledger: toPaymentScope(rendered),
        reason: parsed.data.reason,
        notes: parsed.data.notes?.trim() ?? "",
        revertStatus,
      });

      invalidate.adminPayments();
      invalidate.adminProfiles();
      track(parsed.data.member_id, EVENTS.MANUAL_PAYMENT_VOIDED, { amount: result.amount, revertStatus });
    },
    { action: "voidManualPayment" },
  );
}

export async function getPaymentSummary() {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireFinanceAdmin("Finance role required to view payment summary");

      // Get all payment statuses for the current year
      const data = await dbAdmin.select().from(userPaymentStatus).where(eq(userPaymentStatus.orgId, orgId));

      if (!data) {
        logError(new Error("Failed to query user_payment_status"), { action: "getPaymentSummary" });
        return null;
      }

      // Aggregate the data
      const summary = {
        totalUsers: data.length,
        totalOwed: data.reduce((sum, row) => sum + Number(row.amountOwed || 0), 0),
        totalPaid: data.reduce((sum, row) => sum + Number(row.amountPaid || 0), 0),
        totalBalance: data.reduce((sum, row) => sum + Number(row.balance || 0), 0),
        paidCount: data.filter((row) => row.paymentStatus === "paid").length,
        partialCount: data.filter((row) => row.paymentStatus === "partial").length,
        unpaidCount: data.filter((row) => row.paymentStatus === "unpaid").length,
      };

      return summary;
    },
    { action: "getPaymentSummary" },
  );
}

/**
 * Assign a fee tier to a member in the scope the page rendered. No caller today (kept for the
 * payments surface); routed through the portal-data `assign_fee` writer so the tier decides the
 * event or annual row and must agree with the scope. The acting admin is the caller, never an id
 * the client sends.
 */
export async function assignFeeTier(
  scopeToken: string,
  userId: string,
  feeTierId: string,
  feeType: "base" | "addon" = "base",
) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, scope } = await requireFinancePaymentsScope(scopeToken);

      await applyAdminPaymentOperation(
        orgId,
        profileId,
        { action: "assign_fee", memberId: userId, feeTierId, feeType },
        toPaymentScope(scope),
      );

      invalidate.adminPayments();
      track(profileId, EVENTS.FEE_TIER_ASSIGNED, { userId, feeTierId, feeType });
    },
    { action: "assignFeeTier" },
  );
}

/**
 * Apply a discount code to a member in the scope the page rendered. Like a dues line, an event
 * discount carries the event and no year; an annual one carries the scope's year, never the clock.
 * An event discount needs a code enabled for that event and a member taking part in it.
 */
export async function applyDiscount(scopeToken: string, userId: string, discountCodeId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, scope: rendered } = await requireFinancePaymentsScope(scopeToken);
      const scope = toPaymentScope(rendered);

      if (scope.eventId) await assertEventDiscountAllowed(orgId, scope.eventId, userId, discountCodeId);

      try {
        await dbAdmin.insert(discountsApplied).values({
          userId,
          eventId: scope.eventId ?? null,
          year: scope.eventId ? null : scope.year,
          discountCodeId,
          appliedBy: profileId,
          orgId,
        });
      } catch (err) {
        if (isUniqueViolation(err)) throw new ConflictError("This discount has already been applied");
        throw err;
      }

      invalidate.adminPayments();
      track(profileId, EVENTS.DISCOUNT_APPLIED, { userId, discountCodeId });
    },
    { action: "applyDiscount" },
  );
}

/** The event discount's foreign keys, checked first so a refusal reads as a validation error. */
async function assertEventDiscountAllowed(orgId: string, eventId: string, userId: string, discountCodeId: string) {
  const [eligible] = await dbAdmin
    .select({ id: discountCodeEvents.discountCodeId })
    .from(discountCodeEvents)
    .where(
      and(
        eq(discountCodeEvents.orgId, orgId),
        eq(discountCodeEvents.eventId, eventId),
        eq(discountCodeEvents.discountCodeId, discountCodeId),
      ),
    )
    .limit(1);
  if (!eligible) throw new ValidationError("This discount code is not enabled for this event");
  const [participant] = await dbAdmin
    .select({ id: eventParticipations.id })
    .from(eventParticipations)
    .where(
      and(
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.eventId, eventId),
        eq(eventParticipations.profileId, userId),
        // Declined and cancelled rows are kept, but count as no participation, as in the
        // manual_payment and assign_fee writers (ADR-128).
        inArray(eventParticipations.status, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
      ),
    )
    .limit(1);
  if (!participant) throw new ValidationError("This member does not take part in this event");
}

interface ExportOptions {
  startDate?: string;
  endDate?: string;
}

/**
 * Export payments in Monarch Money CSV format
 * CSV columns: Date, Merchant, Category, Amount
 */
export async function exportForMonarch(options: ExportOptions = {}) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireFinanceAdmin("Finance role required");

      // Default to current year if no dates provided
      const rawStart = options.startDate || `${new Date().getFullYear()}-01-01`;
      const rawEnd = options.endDate || new Date().toISOString().split("T")[0];

      // Client-side checks can be bypassed — never feed raw input to the
      // payment_date::date cast. Reject anything that isn't YYYY-MM-DD and
      // refuse an inverted range here so postgres doesn't raise mid-query.
      const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");
      const rangeSchema = z
        .object({ startDate: dateSchema, endDate: dateSchema })
        .refine((v) => v.startDate <= v.endDate, { message: "startDate must be on or before endDate" });
      const parsedRange = rangeSchema.safeParse({ startDate: rawStart, endDate: rawEnd });
      if (!parsedRange.success) {
        throw new ValidationError(parsedRange.error.issues.map((i) => i.message).join("; "));
      }
      const startDate = parsedRange.data.startDate;
      const endDate = parsedRange.data.endDate;
      // Fee assignments are looked up for the exported range's own year, not the
      // server's current year — otherwise exporting a prior year mislabels every
      // row as "Camp Dues" (the feeMap fallback) instead of the actual tier.
      const year = Number(startDate.slice(0, 4));

      // Get all payments with user details
      const paymentRows = await dbAdmin
        .select({
          id: payments.id,
          userId: payments.userId,
          amount: payments.amount,
          paymentDate: payments.paymentDate,
          paymentMethod: payments.paymentMethod,
          profileName: profiles.name,
          profileEmail: profiles.email,
        })
        .from(payments)
        .leftJoin(profiles, and(eq(payments.userId, profiles.id), eq(profiles.orgId, orgId)))
        .where(
          and(
            eq(payments.orgId, orgId),
            eq(payments.paymentStatus, "succeeded"),
            gte(payments.paymentDate, startDate),
            // endDate is YYYY-MM-DD; postgres casts that to midnight at the
            // *start* of the day. Use exclusive lt against the next day so
            // payments timestamped later on endDate are included.
            sql`${payments.paymentDate} < (${endDate}::date + interval '1 day')`,
          ),
        )
        .orderBy(asc(payments.paymentDate));

      // Get fee assignments to determine category
      const feeAssignmentRows = await dbAdmin
        .select({
          userId: feeAssignments.userId,
          tierName: feeTiers.name,
        })
        .from(feeAssignments)
        .leftJoin(feeTiers, eq(feeAssignments.feeTierId, feeTiers.id))
        .where(and(eq(feeAssignments.year, year), eq(feeAssignments.orgId, orgId)));

      const feeMap = new Map(feeAssignmentRows.map((fa) => [fa.userId, fa.tierName || "Camp Dues"]));

      // Build CSV
      const rows: string[] = ["Date,Merchant,Category,Amount"];

      for (const payment of paymentRows) {
        const date = payment.paymentDate ? new Date(payment.paymentDate).toISOString().split("T")[0] : "";
        const merchant = payment.profileName || payment.profileEmail || "Unknown Member";
        const category = (payment.userId && feeMap.get(payment.userId)) || "Camp Dues";
        const amount = (Number(payment.amount) || 0).toFixed(2);

        // Escape fields with commas/quotes/newlines AND mitigate spreadsheet
        // formula injection: cells starting with =, +, -, @, tab, or CR are
        // treated as formulas by Excel/Sheets/Numbers. Prefix with a single
        // quote so the cell renders as literal text.
        const escapeCsv = (value: string) => {
          const needsFormulaGuard = /^[=+\-@\t\r]/.test(value);
          const guarded = needsFormulaGuard ? `'${value}` : value;
          if (guarded.includes(",") || guarded.includes('"') || guarded.includes("\n")) {
            return `"${guarded.replace(/"/g, '""')}"`;
          }
          return guarded;
        };

        rows.push(`${date},${escapeCsv(merchant)},${escapeCsv(category)},${amount}`);
      }

      return rows.join("\n");
    },
    { action: "exportForMonarch" },
  );
}
