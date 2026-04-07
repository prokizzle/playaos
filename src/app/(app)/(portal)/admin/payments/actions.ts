"use server";

import { and, asc, eq, gte, lte, sql } from "drizzle-orm";

import { EVENTS, track } from "@/lib/analytics";
import { requireOrgContext } from "@/lib/auth/clerk";
import { hasAdminRole } from "@/lib/auth/roles";
import { invalidate } from "@/lib/cache";
import { assertApplicationProfileSync, assertValidProfileTransition, type ProfileStatus } from "@/lib/contracts";
import { db } from "@/lib/drizzle";
import {
  discountsApplied,
  duesPayments,
  feeAssignments,
  feeTiers,
  payments,
  profiles,
  userPaymentStatus,
} from "@/lib/drizzle/schema/schema";
import { ConflictError, ForbiddenError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { logError } from "@/lib/errors/logger";
import { getActiveYear } from "@/lib/queries/active-year";

export async function recordManualPayment(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();

      const payerId = formData.get("user_id") as string;
      const paidForUserId = formData.get("paid_for_user_id") as string | null;
      const amount = parseFloat(formData.get("amount") as string);
      const method = formData.get("method") as string;
      const notes = formData.get("notes") as string;

      // The recipient is either the explicit paid_for user or the payer themselves
      const recipientId = paidForUserId || payerId;

      // Record the payment (user_id = payer)
      const [payment] = await db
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

      // If paying for someone else, create a dues_payment with paid_by tracking
      if (paidForUserId && paidForUserId !== payerId) {
        const currentYear = new Date().getFullYear();
        await db.insert(duesPayments).values({
          paymentId: payment.id,
          userId: paidForUserId,
          paidByUserId: payerId,
          description: notes || "Manual payment",
          itemType: "manual",
          price: amount.toString(),
          discount: "0",
          total: amount.toString(),
          quantity: 1,
          category: "base_dues",
          duesType: "base_dues",
          year: currentYear,
          orgId,
        });
      }

      // Check if recipient should be activated
      const profile = await db.query.profiles.findFirst({
        where: eq(profiles.id, recipientId),
        columns: { status: true },
      });

      const paymentStatusRows = await db.execute<{ get_payment_status: string }>(
        sql`SELECT get_payment_status(${recipientId}::uuid, ${new Date().getFullYear()}::int) AS get_payment_status`,
      );
      const paymentStatusResult = paymentStatusRows[0];

      if (profile?.status === "approved" && paymentStatusResult?.get_payment_status === "paid") {
        // Contract: Validate profile status transition (approved -> active)
        assertValidProfileTransition(profile.status as ProfileStatus, "active");
        await db.update(profiles).set({ status: "active", role: "member" }).where(eq(profiles.id, recipientId));

        // Postcondition: application stays approved while profile becomes active
        assertApplicationProfileSync("approved", "active");
      }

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
      const { orgId } = await requireOrgContext();

      const isFinance = await hasAdminRole("finance");
      if (!isFinance) {
        throw new ForbiddenError("Finance role required to record refunds");
      }

      const memberId = formData.get("member_id") as string;
      const amount = parseFloat(formData.get("amount") as string);
      const reason = (formData.get("reason") as string | null)?.trim() ?? "";

      if (!memberId || Number.isNaN(amount) || amount <= 0 || !reason) {
        throw new Error("Member, valid positive amount, and reason are required");
      }

      const activeCampYear = await getActiveYear(orgId);
      const ledgerYear = activeCampYear?.year ?? new Date().getFullYear();

      // Verify member belongs to this org before mutating
      const memberProfile = await db.query.profiles.findFirst({
        where: and(eq(profiles.id, memberId), eq(profiles.orgId, orgId)),
        columns: { id: true, status: true },
      });
      if (!memberProfile) {
        throw new ForbiddenError("Member not found in this organization");
      }

      const negativeAmount = -amount;

      // Insert a payment record with negative amount
      const [payment] = await db
        .insert(payments)
        .values({
          userId: memberId,
          amount: negativeAmount.toString(),
          paymentMethod: "refund",
          paymentStatus: "succeeded",
          paymentDate: new Date().toISOString(),
          rawWebhookData: { manual: true, refund: true, reason },
          orgId,
        })
        .returning({ id: payments.id });

      if (!payment) {
        throw new Error("Failed to record refund");
      }

      // Create a dues_payment record for the refund (ledger year = org active camp year when set)
      await db.insert(duesPayments).values({
        paymentId: payment.id,
        userId: memberId,
        description: reason,
        itemType: "refund",
        price: negativeAmount.toString(),
        discount: "0",
        total: negativeAmount.toString(),
        quantity: 1,
        category: "base_dues",
        duesType: "base_dues",
        year: ledgerYear,
        orgId,
      });

      // Recalculate payment status
      const paymentStatusRows = await db.execute<{ get_payment_status: string }>(
        sql`SELECT get_payment_status(${memberId}::uuid, ${ledgerYear}::int) AS get_payment_status`,
      );
      const paymentStatusResult = paymentStatusRows[0];

      // If refund causes member to no longer be "paid", demote via allowed transition (active → inactive)
      if (memberProfile.status === "active" && paymentStatusResult?.get_payment_status !== "paid") {
        assertValidProfileTransition(memberProfile.status as ProfileStatus, "inactive");
        await db
          .update(profiles)
          .set({ status: "inactive" })
          .where(and(eq(profiles.id, memberId), eq(profiles.orgId, orgId)));
      }

      invalidate.adminPayments();
      invalidate.adminProfiles();
      track(memberId, EVENTS.REFUND_RECORDED, { amount, reason });
    },
    { action: "recordRefund" },
  );
}

export async function getPaymentSummary() {
  const _year = new Date().getFullYear();

  // Get all payment statuses for the current year
  const data = await db.select().from(userPaymentStatus);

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
}

export async function assignFeeTier(
  userId: string,
  feeTierId: string,
  adminUserId: string,
  feeType: "base" | "addon" = "base",
) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();
      const year = new Date().getFullYear();

      // Constraint changed in migration 00057: UNIQUE(user_id, fee_type, year)
      await db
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
          target: [feeAssignments.userId, feeAssignments.year, feeAssignments.feeType],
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
      const { orgId } = await requireOrgContext();
      const year = new Date().getFullYear();

      try {
        await db.insert(discountsApplied).values({
          userId,
          year,
          discountCodeId,
          appliedBy: adminUserId,
          orgId,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown error";
        if (message.includes("23505") || message.includes("duplicate") || message.includes("unique")) {
          throw new ConflictError("This discount has already been applied");
        }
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
export async function exportForMonarch(options: ExportOptions = {}): Promise<string> {
  // Verify finance role
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    throw new ForbiddenError("Finance role required");
  }

  const year = new Date().getFullYear();

  // Default to current year if no dates provided
  const startDate = options.startDate || `${year}-01-01`;
  const endDate = options.endDate || new Date().toISOString().split("T")[0];

  // Get all payments with user details
  const paymentRows = await db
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
    .leftJoin(profiles, eq(payments.userId, profiles.id))
    .where(
      and(
        eq(payments.paymentStatus, "succeeded"),
        gte(payments.paymentDate, startDate),
        lte(payments.paymentDate, endDate),
      ),
    )
    .orderBy(asc(payments.paymentDate));

  // Get fee assignments to determine category
  const feeAssignmentRows = await db
    .select({
      userId: feeAssignments.userId,
      tierName: feeTiers.name,
    })
    .from(feeAssignments)
    .leftJoin(feeTiers, eq(feeAssignments.feeTierId, feeTiers.id))
    .where(eq(feeAssignments.year, year));

  const feeMap = new Map(feeAssignmentRows.map((fa) => [fa.userId, fa.tierName || "Camp Dues"]));

  // Build CSV
  const rows: string[] = ["Date,Merchant,Category,Amount"];

  for (const payment of paymentRows) {
    const date = payment.paymentDate ? new Date(payment.paymentDate).toISOString().split("T")[0] : "";
    const merchant = payment.profileName || payment.profileEmail || "Unknown Member";
    const category = (payment.userId && feeMap.get(payment.userId)) || "Camp Dues";
    const amount = (Number(payment.amount) || 0).toFixed(2);

    // Escape fields with commas or quotes
    const escapeCsv = (value: string) => {
      if (value.includes(",") || value.includes('"') || value.includes("\n")) {
        return `"${value.replace(/"/g, '""')}"`;
      }
      return value;
    };

    rows.push(`${date},${escapeCsv(merchant)},${escapeCsv(category)},${amount}`);
  }

  return rows.join("\n");
}
