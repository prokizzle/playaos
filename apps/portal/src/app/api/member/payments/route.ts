import { type NextRequest, NextResponse } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { payments } from "@playa-os/db/schema";
import { getMemberDuesBalance, type MemberDuesBalance } from "@playa-os/portal-data/payments/dues-scope";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, desc, eq } from "drizzle-orm";

import { getMemberApiEventScope } from "@/lib/member-api-scope";
import { apiEventScopeError, type RequestEventScope } from "@/lib/request-event-scope";

/**
 * The balance in the request's scope (ADR-132). Undefined with no configured camp year: the
 * history still answers.
 */
function balanceFor(orgId: string, userId: string, scope: RequestEventScope): Promise<MemberDuesBalance | undefined> {
  if (scope.kind === "event") return getMemberDuesBalance(orgId, userId, { year: scope.year, eventId: scope.event.id });
  if (scope.kind === "annual") return getMemberDuesBalance(orgId, userId, { year: scope.year });
  return Promise.resolve(undefined);
}

/**
 * GET /api/member/payments
 * Returns payment status and history for the authenticated member. The status is read in the
 * request's event scope: `?eventId=`, or the configured active camp year, never the server clock.
 * The history lists every payment the member made in the org.
 */
export async function GET(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const scope = await getMemberApiEventScope(user, "read_member_event");
    // Same machine-readable shape as /api/v1/dues and embed /dues/me, which clients already parse.
    if (scope.kind === "event_required") {
      return NextResponse.json(
        {
          error:
            scope.candidates.length > 0
              ? `${scope.year} has more than one event. Choose the event to read or record dues for.`
              : `${scope.year} has no event available to you; ask a camp organizer`,
          code: "EVENT_REQUIRED",
          details: { year: scope.year, candidateEventIds: scope.candidates.map((candidate) => candidate.id) },
        },
        { status: 409 },
      );
    }
    // No configured camp year is not an error here: the status is null and the history answers.
    if (!(scope.kind === "year_required" && scope.reason === "no_active_year")) {
      const scopeError = apiEventScopeError(scope);
      if (scopeError) return scopeError;
    }

    const [balance, paymentHistory] = await Promise.all([
      balanceFor(user.orgId, user.id, scope),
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

    // Get Givebutter campaign URL if configured
    const givebutterUrl = process.env.PLAYAOS_DEMO_MODE === "1" ? null : process.env.GIVEBUTTER_CAMPAIGN_URL;

    return apiSuccess({
      status: balance
        ? {
            paymentStatus: balance.paymentStatus,
            amountOwed: balance.amountOwed,
            amountPaid: balance.amountPaid,
            remaining:
              balance.paymentStatus !== "paid"
                ? (Number(balance.amountOwed) || 0) - (Number(balance.amountPaid) || 0)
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
    logError(error, { action: "member/payments" });
    return apiError("Failed to fetch payment data", 500);
  }
}
