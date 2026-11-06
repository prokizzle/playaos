import { getAnnualPaymentStatus, getDuesStatus } from "@playa-os/db";

import { resolveYearedToolEventScope, type YearedToolEventScope } from "./event-scope.js";

/**
 * Per-member dues status for an explicit year outside the event path. The `user_payment_status`
 * view pins every row to the org's latest active year, so filtering it by any other year returns
 * nothing; this evaluates the same ledger functions for that year (`getAnnualPaymentStatus`, the
 * portal's annual path).
 */
export async function readAnnualDuesStatus(orgId: string, filters: { userId?: string; year: number }) {
  const { userId, year } = filters;
  const rows = await getAnnualPaymentStatus(orgId, year);
  return rows
    .filter((row) => userId === undefined || row.userId === userId)
    .map((row) => ({
      userId: row.userId,
      year,
      paymentStatus: row.paymentStatus,
      amountOwed: row.amountOwed,
      amountPaid: row.amountPaid,
      balance: row.balance,
    }));
}

/**
 * The scope of a dues status read with neither eventId nor year (playa-0i3qp.29): the configured
 * active camp year, resolved like any year-only call. One event is that event; no event is the
 * annual ledger; several events throw EventScopeError EVENT_REQUIRED, which `safeHandler` returns
 * as the `{ error, code, details }` envelope. Undefined when no camp year is configured. Resolved
 * through the MCP's bundled event-scope module so the npm stdio CLI carries it.
 */
export async function resolveActiveDuesScope(orgId: string): Promise<YearedToolEventScope | undefined> {
  const { getActiveYear } = await import("@playa-os/portal-data/queries/active-year");
  const active = await getActiveYear(orgId);
  if (!active) return undefined;
  return resolveYearedToolEventScope(orgId, { year: active.year });
}

/**
 * Dues status for the default scope from `resolveActiveDuesScope`. The annual ledger and the view
 * exclude event rows, so an event year reads `event_user_payment_status`; otherwise the view, which
 * covers the active year.
 */
export async function readActiveDuesStatus(
  orgId: string,
  scope: YearedToolEventScope | undefined,
  userId: string | undefined,
) {
  if (scope?.kind !== "event") return getDuesStatus(orgId, { userId });
  const { listEventDuesStatus } = await import("@playa-os/portal-data/payments/event-dues-status");
  const rows = await listEventDuesStatus(orgId, scope.event.id, { userId });
  return rows.map((row) => ({ ...row, year: scope.year }));
}
