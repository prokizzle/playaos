"use server";

import { dbAdmin } from "@playa-os/db/client";
import {
  discountsApplied,
  duesPayments,
  feeAssignments,
  feeTiers,
  payments,
  profiles,
  userPaymentStatus,
} from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { profileHasAdminRole } from "@playa-os/portal-auth/roles";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { buildRefundablePaymentOptions } from "@playa-os/portal-data/billing/refund-ledger";
import {
  assertApplicationProfileSync,
  assertValidProfileTransition,
  type ProfileStatus,
} from "@playa-os/portal-data/contracts";
import { GivebutterClient } from "@playa-os/portal-data/givebutter/client";
import { getGivebutterSecrets } from "@playa-os/portal-data/givebutter/credentials";
import { requireVerifiedGivebutterRefund } from "@playa-os/portal-data/givebutter/verify-refund";
import { getMemberDuesBalance, isDuesPaid, resolveDuesScope } from "@playa-os/portal-data/payments/dues-scope";
import type { PaymentReadScope } from "@playa-os/portal-data/payments/read-scope";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { invalidate } from "@playa-os/portal-infra/cache";
import { isUniqueViolation } from "@playa-os/portal-infra/db/errors";
import { ConflictError, ForbiddenError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { logError, logInfo } from "@playa-os/portal-infra/errors/logger";
import { and, asc, eq, gte, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";

/**
 * Admin layout gate + finance sub-role — mirrors payments/page.tsx.
 *
 * Reuses `requireAdminContext()`'s profile fetch instead of also calling
 * `hasAdminRole()`, which resolves its own session and re-queries the same
 * profile row (see `apps/portal/src/app/admin/vendors/actions.ts` for the
 * established pattern).
 */
/**
 * The dues lines that belong to `scope`: the event's lines, or the year's annual
 * (`event_id IS NULL`) lines. Backfilled event lines keep their year as provenance, so the year
 * alone no longer separates the two ledgers (playa-0i3qp.29, ADR-132).
 */
function duesLinesInScope(scope: PaymentReadScope) {
  return scope.eventId
    ? eq(duesPayments.eventId, scope.eventId)
    : and(eq(duesPayments.year, scope.year), isNull(duesPayments.eventId));
}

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

export async function recordManualPayment(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireFinanceAdmin("Finance role required to record manual payments");
      const activeCampYear = await getActiveYear(orgId);
      if (!activeCampYear) throw new ValidationError("No active camp year");
      const ledgerYear = activeCampYear.year;
      // The active year's ledger: its event when it has one, else the annual ledger. Recording
      // an annual line for an event year would leave the event balance unpaid (playa-0i3qp.29).
      const scope = await resolveDuesScope(orgId, ledgerYear);

      // Validate inputs before parsing — bare parseFloat on a missing input
      // becomes NaN, and NaN.toString() inserts the literal "NaN" into a
      // numeric column. Same risk for method / payer.
      const payerIdRaw = formData.get("user_id");
      const methodRaw = formData.get("method");
      const amountRaw = formData.get("amount");

      const recordPaymentSchema = z.object({
        user_id: z.string().min(1, "Payer id is required"),
        paid_for_user_id: z.string().nullish(),
        amount: z.coerce.number().positive("Amount must be greater than zero"),
        method: z.string().min(1, "Payment method is required"),
        notes: z.string().nullish(),
      });
      const parsed = recordPaymentSchema.safeParse({
        user_id: payerIdRaw,
        paid_for_user_id: formData.get("paid_for_user_id"),
        amount: amountRaw,
        method: methodRaw,
        notes: formData.get("notes"),
      });
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues.map((i) => i.message).join("; "));
      }

      const payerId = parsed.data.user_id;
      const paidForUserId = parsed.data.paid_for_user_id || null;
      const amount = parsed.data.amount;
      const method = parsed.data.method;
      const notes = parsed.data.notes ?? "";

      // The recipient is either the explicit paid_for user or the payer themselves
      const recipientId = paidForUserId || payerId;

      // Wrap all database operations in a transaction to ensure atomicity
      await dbAdmin.transaction(async (tx) => {
        // An event line only counts for a participant: event_user_payment_status lists
        // participants only, so a line for anyone else would be money no balance shows.
        if (scope.eventId && !(await getMemberDuesBalance(orgId, recipientId, scope, tx))) {
          throw new ValidationError("This member is not a participant of the active event");
        }

        // Record the payment (user_id = payer)
        const [payment] = await tx
          .insert(payments)
          .values({
            userId: payerId,
            amount: amount.toString(),
            paymentMethod: method,
            paymentStatus: "succeeded",
            paymentDate: new Date().toISOString(),
            rawWebhookData: { manual: true, notes, paid_for_user_id: paidForUserId },
            orgId,
          })
          .returning({ id: payments.id });

        if (!payment) {
          throw new Error("Failed to record payment");
        }

        await tx.insert(duesPayments).values({
          paymentId: payment.id,
          userId: recipientId,
          paidByUserId: paidForUserId && paidForUserId !== payerId ? payerId : null,
          description: notes || "Manual payment",
          itemType: "manual",
          price: amount.toString(),
          discount: "0",
          total: amount.toString(),
          quantity: 1,
          category: "base_dues",
          duesType: "base_dues",
          eventId: scope.eventId ?? null,
          year: scope.eventId ? null : ledgerYear,
          orgId,
        });

        // Check if recipient should be activated
        const profile = await tx.query.profiles.findFirst({
          where: and(eq(profiles.id, recipientId), eq(profiles.orgId, orgId)),
          columns: { status: true },
        });

        if (profile?.status === "approved" && (await isDuesPaid(tx, orgId, recipientId, scope))) {
          // Contract: Validate profile status transition (approved -> active)
          assertValidProfileTransition(profile.status as ProfileStatus, "active");
          await tx
            .update(profiles)
            .set({ status: "active", role: "member" })
            .where(and(eq(profiles.id, recipientId), eq(profiles.orgId, orgId)));

          // Postcondition: application stays approved while profile becomes active
          assertApplicationProfileSync("approved", "active");
        }
      });

      invalidate.adminPayments();
      invalidate.adminProfiles();
      track(recipientId, EVENTS.MANUAL_PAYMENT_RECORDED, { amount, method });
    },
    { action: "recordManualPayment" },
  );
}

export async function recordRefund(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireFinanceAdmin("Finance role required to record refunds");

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

      const activeCampYear = await getActiveYear(orgId);
      if (!activeCampYear) throw new ValidationError("No active camp year");
      const ledgerYear = activeCampYear.year;
      // Refunds act on the active year's ledger: its event's lines, or its annual lines.
      const scope = await resolveDuesScope(orgId, ledgerYear);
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
        // Verify member belongs to this org inside the transaction to avoid stale status
        const memberProfile = await tx.query.profiles.findFirst({
          where: and(eq(profiles.id, memberId), eq(profiles.orgId, orgId)),
          columns: { id: true, status: true },
        });
        if (!memberProfile) {
          throw new ForbiddenError("Member not found in this organization");
        }

        await tx.execute(sql`
          SELECT pay.id
          FROM payments pay
          INNER JOIN dues_payments dp ON dp.payment_id = pay.id
          WHERE dp.user_id = ${memberId}::uuid
            AND ${
              scope.eventId
                ? sql`dp.event_id = ${scope.eventId}::uuid`
                : sql`dp.year = ${ledgerYear}::int AND dp.event_id IS NULL`
            }
            AND dp.org_id = ${orgId}::uuid
            AND pay.org_id = ${orgId}::uuid
          FOR UPDATE
        `);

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

        // The refund line joins the original's ledger: the active event, or the annual year.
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

        // If refund causes member to no longer be "paid" in that ledger, optionally revert to
        // approved. The admin confirms this choice in the refund dialog (revert_status flag).
        const stillPaid = await isDuesPaid(tx, orgId, memberId, scope);
        if (revertStatus && memberProfile.status === "active" && !stillPaid) {
          assertValidProfileTransition(memberProfile.status as ProfileStatus, "approved");
          await tx
            .update(profiles)
            .set({ status: "approved" })
            .where(and(eq(profiles.id, memberId), eq(profiles.orgId, orgId), eq(profiles.status, "active")));
        }
      });

      invalidate.adminPayments();
      invalidate.adminProfiles();
      track(memberId, EVENTS.REFUND_RECORDED, { amount, reason, revertStatus });
    },
    { action: "recordRefund" },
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

export async function assignFeeTier(
  userId: string,
  feeTierId: string,
  adminUserId: string,
  feeType: "base" | "addon" = "base",
) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireFinanceAdmin("Finance role required to assign fee tiers");
      const activeCampYear = await getActiveYear(orgId);
      if (!activeCampYear) throw new ValidationError("No active camp year");
      const year = activeCampYear.year;

      // Constraint changed in migration 00057: UNIQUE(user_id, fee_type, year)
      await dbAdmin
        .insert(feeAssignments)
        .values({
          userId,
          year,
          feeTierId,
          feeType,
          assignedBy: adminUserId,
          orgId,
        })
        .onConflictDoUpdate({
          target: [feeAssignments.orgId, feeAssignments.userId, feeAssignments.year, feeAssignments.feeType],
          targetWhere: isNull(feeAssignments.eventId),
          set: {
            feeTierId,
            assignedBy: adminUserId,
          },
        });

      invalidate.adminPayments();
      track(adminUserId, EVENTS.FEE_TIER_ASSIGNED, { userId, feeTierId, feeType });
    },
    { action: "assignFeeTier" },
  );
}

export async function applyDiscount(userId: string, discountCodeId: string, adminUserId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireFinanceAdmin("Finance role required to apply discounts");
      const activeCampYear = await getActiveYear(orgId);
      if (!activeCampYear) throw new ValidationError("No active camp year");
      const year = activeCampYear.year;

      try {
        await dbAdmin.insert(discountsApplied).values({
          userId,
          year,
          discountCodeId,
          appliedBy: adminUserId,
          orgId,
        });
      } catch (err) {
        if (isUniqueViolation(err)) throw new ConflictError("This discount has already been applied");
        throw err;
      }

      invalidate.adminPayments();
      track(adminUserId, EVENTS.DISCOUNT_APPLIED, { userId, discountCodeId });
    },
    { action: "applyDiscount" },
  );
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
