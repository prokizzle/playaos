import { type NextRequest, NextResponse } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { payments } from "@playa-os/db/schema";
import { DuesEventRequiredError, getActiveYearDuesBalance } from "@playa-os/portal-data/payments/dues-scope";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, desc, eq } from "drizzle-orm";

/**
 * GET /api/member/payments
 * Returns payment status and history for the authenticated member.
 */
export async function GET(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    // Get payment status from calculated view and payment history in parallel
    const [balance, paymentHistory] = await Promise.all([
      // Active camp year balance from the ledger that owns it (playa-0i3qp.29).
      getActiveYearDuesBalance(user.orgId, user.id),

      dbAdmin
        .select({
          id: payments.id,
          amount: payments.amount,
          paymentMethod: payments.paymentMethod,
          paymentStatus: payments.paymentStatus,
          givebutterTransactionId: payments.givebutterTransactionId,
          paymentDate: payments.paymentDate,
          createdAt: payments.createdAt,
        })
        .from(payments)
        .where(and(eq(payments.userId, user.id), eq(payments.orgId, user.orgId)))
        .orderBy(desc(payments.createdAt)),
    ]);

    const paymentStatus = balance ?? null;

    // Get Givebutter campaign URL if configured
    const givebutterUrl = process.env.PLAYAOS_DEMO_MODE === "1" ? null : process.env.GIVEBUTTER_CAMPAIGN_URL;

    return apiSuccess({
      status: paymentStatus
        ? {
            paymentStatus: paymentStatus.paymentStatus,
            amountOwed: paymentStatus.amountOwed,
            amountPaid: paymentStatus.amountPaid,
            remaining:
              paymentStatus.paymentStatus !== "paid"
                ? (Number(paymentStatus.amountOwed) || 0) - (Number(paymentStatus.amountPaid) || 0)
                : 0,
          }
        : null,
      history: paymentHistory.map((p) => ({
        id: p.id,
        amount: p.amount,
        method: p.paymentMethod,
        status: p.paymentStatus,
        transactionId: p.givebutterTransactionId,
        paymentDate: p.paymentDate,
        createdAt: p.createdAt,
      })),
      paymentUrl: givebutterUrl || null,
    });
  } catch (error) {
    // Same machine-readable shape as /api/v1/dues and embed /dues/me.
    if (error instanceof DuesEventRequiredError) {
      return NextResponse.json(
        {
          error: error.message,
          code: "EVENT_REQUIRED",
          details: { year: error.year, candidateEventIds: error.candidateEventIds },
        },
        { status: 409 },
      );
    }
    logError(error, { action: "member/payments" });
    return apiError("Failed to fetch payment data", 500);
  }
}
