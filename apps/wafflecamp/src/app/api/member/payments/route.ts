import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { globalBackend } from "@/lib/playaos/flag";
import { legacyMobileHostRequired } from "@/lib/playaos/mobile-host-response";

/**
 * GET /api/member/payments
 * Returns payment status and history for the authenticated member.
 */
export async function GET(request: NextRequest) {
  if (globalBackend() === "playaos") {
    const auth = await authenticatePlayaosApi(request, false);
    if (auth instanceof Response) return auth;
    return legacyMobileHostRequired();
  }
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    // Get payment status from calculated view
    const { data: paymentStatus } = await supabase
      .from("user_payment_status")
      .select("amount_owed, amount_paid, payment_status")
      .eq("user_id", user.id)
      .single();

    // Get payment history
    const { data: payments, error: paymentsError } = await supabase
      .from("payments")
      .select(
        `
        id,
        amount,
        payment_method,
        payment_status,
        givebutter_transaction_id,
        payment_date,
        created_at
      `,
      )
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });

    if (paymentsError) {
      throw paymentsError;
    }

    // Get Givebutter campaign URL if configured
    const givebutterUrl = process.env.GIVEBUTTER_CAMPAIGN_URL;

    return apiSuccess({
      status: paymentStatus
        ? {
            paymentStatus: paymentStatus.payment_status,
            amountOwed: paymentStatus.amount_owed,
            amountPaid: paymentStatus.amount_paid,
            remaining:
              paymentStatus.payment_status !== "paid"
                ? (paymentStatus.amount_owed || 0) - (paymentStatus.amount_paid || 0)
                : 0,
          }
        : null,
      history: (payments || []).map((p) => ({
        id: p.id,
        amount: p.amount,
        method: p.payment_method,
        status: p.payment_status,
        transactionId: p.givebutter_transaction_id,
        paymentDate: p.payment_date,
        createdAt: p.created_at,
      })),
      paymentUrl: givebutterUrl || null,
    });
  } catch (error) {
    logError(error, { action: "member/payments" });
    return apiError("Failed to fetch payment data", 500);
  }
}
