"use server";

import { EVENTS, track } from "@/lib/analytics";
import { hasAdminRole } from "@/lib/auth/roles";
import { invalidate } from "@/lib/cache";
import { withCsvUtf8Bom } from "@/lib/csv/utf8-bom";
import { ActionError, ForbiddenError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { logError, logWarning } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors/result";
import { GivebutterClient } from "@/lib/givebutter/client";
import { verifyGivebutterRefund } from "@/lib/givebutter/verify-refund";
import { activateIfPaid } from "@/lib/payments/activate-if-paid";
import { requirePlayaosFinance } from "@/lib/playaos/finance-request";
import { resolveBackend } from "@/lib/playaos/flag";
import { getProfileById } from "@/lib/queries";
import { createServiceClient } from "@/lib/supabase/server";
import { applyRefundToPayment } from "@/lib/webhooks/givebutter";

export interface UnmatchedRefund {
  id: string;
  amount: number;
  method: string | null;
  reason: string | null;
  refunded_at: string;
  givebutter_refund_id: number;
}

export interface MemberPayment {
  id: string;
  amount: number;
  payment_status: string | null;
  payment_date: string | null;
  payment_method: string | null;
}

export async function getUnmatchedRefunds(): Promise<UnmatchedRefund[]> {
  if (resolveBackend("payments") === "playaos") return (await requirePlayaosFinance()).finance.unmatchedRefunds();
  await requireAuth();

  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) throw new ForbiddenError("Finance role required to view unmatched refunds");

  const admin = createServiceClient();
  const { data, error } = await admin
    .from("refund_events")
    .select("id, amount, method, reason, refunded_at, givebutter_refund_id")
    .is("payment_id", null)
    .order("refunded_at", { ascending: false });

  if (error) {
    logError(error, { action: "getUnmatchedRefunds" });
    return [];
  }

  return (data ?? []).map((r) => ({
    ...r,
    amount: Number(r.amount),
  }));
}

export async function getMemberPayments(userId: string): Promise<MemberPayment[]> {
  if (resolveBackend("payments") === "playaos") return (await requirePlayaosFinance()).finance.memberPayments(userId);
  await requireAuth();

  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) throw new ForbiddenError("Finance role required to view member payments");

  const admin = createServiceClient();
  const { data, error } = await admin
    .from("payments")
    .select("id, amount, payment_status, payment_date, payment_method")
    .eq("user_id", userId)
    .eq("payment_status", "succeeded")
    .order("payment_date", { ascending: false });

  if (error) {
    logError(error, { action: "getMemberPayments" });
    throw new ActionError("Failed to load member payments", "DATABASE");
  }

  return (data ?? []).map((p) => ({ ...p, amount: Number(p.amount) }));
}

export async function linkRefundToPayment(refundEventId: string, paymentId: string): Promise<Result<void>> {
  if (resolveBackend("payments") === "playaos")
    return withErrorHandling(
      async () => {
        await (await requirePlayaosFinance()).finance.operate({ action: "link_refund", refundEventId, paymentId });
        invalidate.adminPayments();
        invalidate.adminProfiles();
      },
      { action: "linkRefundToPayment" },
    );
  return withErrorHandling(
    async () => {
      const adminUser = await requireAuth();

      const hasFinance = await hasAdminRole("finance");
      if (!hasFinance) throw new ForbiddenError("Finance role required");

      const admin = createServiceClient();

      const [{ data: refundEvent, error: refundEventError }, { data: payment, error: paymentError }] =
        await Promise.all([
          admin.from("refund_events").select("id, amount, refunded_at, payment_id").eq("id", refundEventId).single(),
          admin
            .from("payments")
            .select("id, payment_status, user_id, givebutter_transaction_id")
            .eq("id", paymentId)
            .single(),
        ]);

      if (refundEventError) {
        if (refundEventError.code === "PGRST116") throw new ActionError("Refund event not found", "NOT_FOUND");
        throw new ActionError(refundEventError.message, "DATABASE");
      }
      if (!refundEvent) throw new ActionError("Refund event not found", "NOT_FOUND");
      if (refundEvent.payment_id) throw new ActionError("Refund already linked to a payment", "CONFLICT");
      if (paymentError) {
        if (paymentError.code === "PGRST116") throw new ActionError("Payment not found", "NOT_FOUND");
        throw new ActionError(paymentError.message, "DATABASE");
      }
      if (!payment) throw new ActionError("Payment not found", "NOT_FOUND");
      if (payment.payment_status !== "succeeded")
        throw new ActionError("Only succeeded payments can be linked to a refund", "VALIDATION");
      if (!payment.user_id) throw new ActionError("Payment has no associated member", "VALIDATION");

      const { data: payer } = await getProfileById(admin, payment.user_id, "id, name, email, status");
      if (!payer) throw new ActionError("Member not found", "NOT_FOUND");

      // Atomically claim the refund_events row before running side effects.
      // If another admin linked it concurrently, the WHERE payment_id IS NULL guard
      // returns 0 rows and we abort before mutating any payment data.
      const { data: claimedEvent, error: claimError } = await admin
        .from("refund_events")
        .update({ payment_id: paymentId, linked_by: adminUser.id, linked_at: new Date().toISOString() })
        .eq("id", refundEventId)
        .is("payment_id", null)
        .select("id")
        .single();
      if (claimError || !claimedEvent) throw new ActionError("Refund already linked by another admin", "CONFLICT");

      try {
        await applyRefundToPayment(
          admin,
          paymentId,
          payer,
          refundEvent.refunded_at ?? new Date().toISOString(),
          payment.givebutter_transaction_id ?? undefined,
          refundEvent.amount != null ? Number(refundEvent.amount) : undefined,
        );
      } catch (applyError) {
        // Release the claim so the refund event remains linkable after a side-effect failure.
        const { error: rollbackError } = await admin
          .from("refund_events")
          .update({ payment_id: null, linked_by: null, linked_at: null })
          .eq("id", refundEventId);
        if (rollbackError) {
          logError(rollbackError, { action: "linkRefundToPayment.rollbackClaim", extra: { refundEventId } });
        }
        throw applyError;
      }

      invalidate.adminPayments();
      invalidate.adminProfiles();
    },
    { action: "linkRefundToPayment" },
  );
}

export async function recordManualPayment(formData: FormData): Promise<Result<void>> {
  if (resolveBackend("payments") === "playaos")
    return withErrorHandling(
      async () => {
        await (await requirePlayaosFinance()).finance.operate({
          action: "manual_payment",
          payerId: String(formData.get("user_id") ?? ""),
          paidForUserId: String(formData.get("paid_for_user_id") ?? "") || null,
          amount: Number(formData.get("amount")),
          method: String(formData.get("method") ?? ""),
          notes: String(formData.get("notes") ?? ""),
        });
        invalidate.adminPayments();
        invalidate.adminProfiles();
      },
      { action: "recordManualPayment" },
    );
  return withErrorHandling(
    async () => {
      await requireAuth();

      const hasFinance = await hasAdminRole("finance");
      if (!hasFinance) throw new ForbiddenError("Finance role required");

      const supabase = createServiceClient();

      const payerId = formData.get("user_id") as string;
      const paidForUserId = formData.get("paid_for_user_id") as string | null;
      const amount = parseFloat(formData.get("amount") as string);
      const method = formData.get("method") as string;
      const notes = formData.get("notes") as string;

      // The recipient is either the explicit paid_for user or the payer themselves
      const recipientId = paidForUserId || payerId;

      // Record the payment (user_id = payer)
      const { data: payment, error: paymentError } = await supabase
        .from("payments")
        .insert({
          user_id: payerId,
          amount,
          payment_method: method,
          payment_status: "succeeded",
          payment_date: new Date().toISOString(),
          raw_webhook_data: { manual: true, notes, paid_for_user_id: paidForUserId },
        })
        .select("id")
        .single();

      if (paymentError) {
        throw new ActionError(paymentError.message, "DATABASE");
      }

      // Every manual payment needs a dues line item so dues views and payment summaries stay in sync.
      if (payment) {
        const currentYear = new Date().getFullYear();
        const { error: duesError } = await supabase.from("dues_payments").insert({
          payment_id: payment.id,
          user_id: recipientId,
          paid_by_user_id: paidForUserId && paidForUserId !== payerId ? payerId : null,
          description: notes || "Manual payment",
          item_type: "manual",
          price: amount,
          discount: 0,
          total: amount,
          quantity: 1,
          category: "base_dues",
          dues_type: "base_dues",
          year: currentYear,
        });
        if (duesError) throw new ActionError(duesError.message, "DATABASE");
      }

      // Auto-activate recipient if their base dues are now covered
      await activateIfPaid(supabase, recipientId, new Date().getFullYear());

      invalidate.adminPayments();
      invalidate.adminProfiles();
      track(recipientId, EVENTS.MANUAL_PAYMENT_RECORDED, { amount, method });
    },
    { action: "recordManualPayment" },
  );
}

export async function getPaymentSummary() {
  if (resolveBackend("payments") === "playaos") return (await requirePlayaosFinance()).finance.summary();
  const supabase = createServiceClient();

  // Get all payment statuses for the current year
  const { data, error } = await supabase.from("user_payment_status").select("*");

  if (error) {
    logError(error, { action: "getPaymentSummary" });
    return null;
  }

  // Aggregate the data
  const summary = {
    totalUsers: data.length,
    totalOwed: data.reduce((sum, row) => sum + (row.amount_owed || 0), 0),
    totalPaid: data.reduce((sum, row) => sum + (row.amount_paid || 0), 0),
    totalBalance: data.reduce((sum, row) => sum + (row.balance || 0), 0),
    paidCount: data.filter((row) => row.payment_status === "paid").length,
    partialCount: data.filter((row) => row.payment_status === "partial").length,
    unpaidCount: data.filter((row) => row.payment_status === "unpaid").length,
  };

  return summary;
}

export async function assignFeeTier(
  memberId: string,
  feeTierId: string,
  feeType: "base" | "addon" = "base",
): Promise<Result<void>> {
  if (resolveBackend("payments") === "playaos")
    return withErrorHandling(
      async () => {
        await (await requirePlayaosFinance()).finance.operate({ action: "assign_fee", memberId, feeTierId, feeType });
        invalidate.adminPayments();
      },
      { action: "assignFeeTier" },
    );
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = createServiceClient();
      const year = new Date().getFullYear();

      // Constraint changed in migration 00057: UNIQUE(user_id, fee_type, year)
      const { error } = await supabase.from("fee_assignments").upsert(
        {
          user_id: memberId,
          year,
          fee_tier_id: feeTierId,
          fee_type: feeType,
          assigned_by: user.id,
        },
        {
          onConflict: "user_id,fee_type,year",
        },
      );

      if (error) {
        throw new ActionError(error.message, "DATABASE");
      }

      invalidate.adminPayments();
      track(user.id, EVENTS.FEE_TIER_ASSIGNED, { memberId, feeTierId, feeType });
    },
    { action: "assignFeeTier" },
  );
}

export async function refundPayment(paymentId: string): Promise<Result<void>> {
  if (resolveBackend("payments") === "playaos")
    return withErrorHandling(
      async () => {
        await (await requirePlayaosFinance()).finance.operate({ action: "refund", paymentId });
        invalidate.adminPayments();
        invalidate.adminProfiles();
      },
      { action: "refundPayment" },
    );
  return withErrorHandling(
    async () => {
      await requireAuth();

      const hasFinance = await hasAdminRole("finance");
      if (!hasFinance) throw new ForbiddenError("Finance role required");

      const admin = createServiceClient();

      const { data: payment, error: fetchError } = await admin
        .from("payments")
        .select("id, payment_status, user_id, amount, givebutter_transaction_id")
        .eq("id", paymentId)
        .single();

      if (fetchError || !payment) throw new ActionError("Payment not found", "NOT_FOUND");
      if (payment.payment_status === "refunded") throw new ActionError("Payment already refunded", "CONFLICT");
      if (payment.payment_status !== "succeeded")
        throw new ActionError("Only succeeded payments can be refunded", "VALIDATION");
      if (!payment.user_id) throw new ActionError("Payment has no associated member", "VALIDATION");

      const { data: payer } = await getProfileById(admin, payment.user_id, "id, name, email, status");
      if (!payer) throw new ActionError("Member not found", "NOT_FOUND");

      // Givebutter owns the ledger for anything it processed, so confirm the
      // refund exists there before mirroring it. A local-only refund reads as
      // unpaid dues and triggers nudge emails for money the member never got
      // back (WAFW-435). Payments with no transaction id were recorded manually
      // and have nothing to verify against.
      let refundedAt = new Date().toISOString();

      if (payment.givebutter_transaction_id) {
        const verification = await verifyGivebutterRefund(new GivebutterClient(), payment.givebutter_transaction_id);

        if (!verification.verified) {
          throw new ActionError(
            verification.reason === "no_line_items_in_response"
              ? "Couldn't read this transaction's refund status from Givebutter, so the refund wasn't recorded. Try again shortly."
              : "Givebutter shows this transaction as not refunded. Issue the refund in Givebutter first — it syncs back here automatically.",
            "VALIDATION",
          );
        }

        refundedAt = verification.refundedAt ?? refundedAt;
      } else {
        logWarning("Refunding a payment with no Givebutter transaction id — nothing to verify against", {
          action: "refundPayment.unverifiable",
          extra: { paymentId, userId: payment.user_id },
        });
      }

      await applyRefundToPayment(
        admin,
        paymentId,
        payer,
        refundedAt,
        payment.givebutter_transaction_id ?? undefined,
        payment.amount != null ? Number(payment.amount) : undefined,
      );

      track(payment.user_id, EVENTS.MANUAL_PAYMENT_RECORDED, { refund: true, amount: payment.amount });

      invalidate.adminPayments();
      invalidate.adminProfiles();
    },
    { action: "refundPayment" },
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
  if (resolveBackend("payments") === "playaos") return (await requirePlayaosFinance()).finance.exportMonarch(options);
  // Verify finance role
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    throw new Error("Finance role required");
  }

  const supabase = await createServiceClient();
  const year = new Date().getFullYear();

  // Default to current year if no dates provided
  const startDate = options.startDate || `${year}-01-01`;
  const endDate = options.endDate || new Date().toISOString().split("T")[0];

  // Get all payments with user details
  const query = supabase
    .from("payments")
    .select(`
      id,
      user_id,
      amount,
      payment_date,
      payment_method,
      profile:profiles!payments_user_id_fkey(name, email)
    `)
    .eq("payment_status", "succeeded")
    .gte("payment_date", startDate)
    .lte("payment_date", endDate)
    .order("payment_date", { ascending: true });

  const { data: payments, error } = await query;

  if (error) {
    logError(error, { action: "exportForMonarch" });
    throw new Error("Failed to fetch payments");
  }

  // Get fee assignments to determine category
  const { data: feeAssignments } = await supabase
    .from("fee_assignments")
    .select(`
      user_id,
      fee_tier:fee_tiers(name)
    `)
    .eq("year", year);

  const feeMap = new Map(
    feeAssignments?.map((fa) => [fa.user_id, (fa.fee_tier as { name: string } | null)?.name || "Camp Dues"]) || [],
  );

  // Build CSV
  const rows: string[] = ["Date,Merchant,Category,Amount"];

  for (const payment of payments || []) {
    const profile = payment.profile as { name: string | null; email: string | null } | null;
    const date = payment.payment_date ? new Date(payment.payment_date).toISOString().split("T")[0] : "";
    const merchant = profile?.name || profile?.email || "Unknown Member";
    const category = (payment.user_id && feeMap.get(payment.user_id)) || "Camp Dues";
    const amount = (payment.amount || 0).toFixed(2);

    // Escape fields with commas or quotes
    const escapeCsv = (value: string) => {
      if (value.includes(",") || value.includes('"') || value.includes("\n")) {
        return `"${value.replace(/"/g, '""')}"`;
      }
      return value;
    };

    rows.push(`${date},${escapeCsv(merchant)},${escapeCsv(category)},${amount}`);
  }

  return withCsvUtf8Bom(rows.join("\n"));
}
