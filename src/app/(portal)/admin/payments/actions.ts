"use server";

import { EVENTS, track } from "@/lib/analytics";
import { hasAdminRole } from "@/lib/auth/roles";
import { invalidate } from "@/lib/cache";
import { assertApplicationProfileSync, assertValidProfileTransition, type ProfileStatus } from "@/lib/contracts";
import { logError } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

export async function recordManualPayment(formData: FormData) {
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

  if (paymentError) return { error: paymentError.message };

  // If paying for someone else, create a dues_payment with paid_by tracking
  if (paidForUserId && paidForUserId !== payerId && payment) {
    const currentYear = new Date().getFullYear();
    await supabase.from("dues_payments").insert({
      payment_id: payment.id,
      user_id: paidForUserId,
      paid_by_user_id: payerId,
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
  }

  // Check if recipient should be activated
  const { data: profile } = await supabase.from("profiles").select("status").eq("id", recipientId).single();

  const { data: paymentStatus } = await supabase.rpc("get_payment_status", {
    p_user_id: recipientId,
    p_year: new Date().getFullYear(),
  });

  if (profile?.status === "approved" && paymentStatus === "paid") {
    // Contract: Validate profile status transition (approved → active)
    assertValidProfileTransition(profile.status as ProfileStatus, "active");
    await supabase.from("profiles").update({ status: "active", role: "member" }).eq("id", recipientId);

    // Postcondition: application stays approved while profile becomes active
    assertApplicationProfileSync("approved", "active");
  }

  invalidate.adminPayments();
  invalidate.adminProfiles();
  track(recipientId, EVENTS.MANUAL_PAYMENT_RECORDED, { amount, method });
  return { success: true };
}

export async function getPaymentSummary() {
  const supabase = createServiceClient();
  const _year = new Date().getFullYear();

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
  userId: string,
  feeTierId: string,
  adminUserId: string,
  feeType: "base" | "addon" = "base",
) {
  const supabase = createServiceClient();
  const year = new Date().getFullYear();

  // Constraint changed in migration 00057: UNIQUE(user_id, fee_type, year)
  const { error } = await supabase.from("fee_assignments").upsert(
    {
      user_id: userId,
      year,
      fee_tier_id: feeTierId,
      fee_type: feeType,
      assigned_by: adminUserId,
    },
    {
      onConflict: "user_id,fee_type,year",
    },
  );

  if (error) return { error: error.message };

  invalidate.adminPayments();
  track(adminUserId, EVENTS.FEE_TIER_ASSIGNED, { userId, feeTierId, feeType });
  return { success: true };
}

export async function applyDiscount(userId: string, discountCodeId: string, adminUserId: string) {
  const supabase = createServiceClient();
  const year = new Date().getFullYear();

  const { error } = await supabase.from("discounts_applied").insert({
    user_id: userId,
    year,
    discount_code_id: discountCodeId,
    applied_by: adminUserId,
  });

  if (error) {
    if (error.code === "23505") {
      return { error: "This discount has already been applied" };
    }
    return { error: error.message };
  }

  invalidate.adminPayments();
  track(adminUserId, EVENTS.DISCOUNT_APPLIED, { userId, discountCodeId });
  return { success: true };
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

  return rows.join("\n");
}
