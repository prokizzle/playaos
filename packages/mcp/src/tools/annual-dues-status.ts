import { getAnnualPaymentStatus, getDuesStatus } from "@playa-os/db";

/**
 * Per-member dues status outside the event path. The `user_payment_status` view pins every row to
 * the org's latest active year, so filtering it by any other year returns nothing. For an explicit
 * year this evaluates the same ledger functions for that year (`getAnnualPaymentStatus`, the
 * portal's annual path); with no year it keeps the view's active-year overview.
 */
export async function readAnnualDuesStatus(orgId: string, filters: { userId?: string; year?: number }) {
  const { userId, year } = filters;
  if (year === undefined) return getDuesStatus(orgId, { userId });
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
