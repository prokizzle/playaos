import type { AdminPaymentOperation, PlayaOSClient } from "@playaos/api-client";

import { financeRequest } from "./finance-error";
export function buildFinanceDomain(getClient: () => PlayaOSClient) {
  return {
    async page(year?: number) {
      const data = await getClient().payments.adminPage({ year });
      return {
        ...data,
        unmatchedRefunds: data.unmatchedRefunds.map((row) => ({
          id: row.id,
          amount: Number(row.amount),
          method: row.method,
          reason: row.reason,
          refunded_at: row.refundedAt,
          givebutter_refund_id: Number(row.givebutterRefundId),
        })),
      };
    },
    operate(input: AdminPaymentOperation) {
      return financeRequest(() => getClient().payments.adminOperation(input));
    },
    async unmatchedRefunds() {
      return (await getClient().payments.unmatchedRefunds()).map((row) => ({
        id: row.id,
        amount: Number(row.amount),
        method: row.method,
        reason: row.reason,
        refunded_at: row.refundedAt,
        givebutter_refund_id: Number(row.givebutterRefundId),
      }));
    },
    async memberPayments(id: string) {
      return (await getClient().payments.memberPayments(id)).map((row) => ({
        id: row.id,
        amount: Number(row.amount),
        payment_status: row.paymentStatus,
        payment_date: row.paymentDate,
        payment_method: row.paymentMethod,
      }));
    },
    summary() {
      return getClient().payments.adminSummary();
    },
    async exportMonarch(options: { startDate?: string; endDate?: string } = {}) {
      return (await getClient().payments.exportMonarch({ from: options.startDate, to: options.endDate })).csv;
    },
  };
}
export type FinanceDomain = ReturnType<typeof buildFinanceDomain>;
