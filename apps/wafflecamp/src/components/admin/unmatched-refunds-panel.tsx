"use client";

import { useRouter } from "next/navigation";

import type { UnmatchedRefund } from "@/app/(portal)/admin/payments/actions";

import { LinkRefundDialog } from "./link-refund-dialog";

interface Member {
  id: string;
  name: string;
  email: string;
}

interface UnmatchedRefundsPanelActions {
  getMemberPayments: typeof import("@/app/(portal)/admin/payments/actions").getMemberPayments;
  linkRefundToPayment: typeof import("@/app/(portal)/admin/payments/actions").linkRefundToPayment;
}

interface Props {
  refunds: UnmatchedRefund[];
  members: Member[];
  actions: UnmatchedRefundsPanelActions;
}

export function UnmatchedRefundsPanel({ refunds, members, actions }: Props) {
  const router = useRouter();

  if (refunds.length === 0) return null;

  return (
    <div className="card border border-warning/30 bg-base-100 shadow">
      <div className="card-body border-base-300 border-b px-5 py-3">
        <h2 className="flex items-center gap-2 font-semibold text-warning">
          <span aria-hidden="true">⚠</span> Unmatched Refunds ({refunds.length})
        </h2>
        <p className="text-base-content/60 text-sm">
          These refunds arrived via webhook but couldn&apos;t be automatically matched to a payment. Link each one to
          the correct member to mark their payment as refunded.
        </p>
      </div>
      <div className="card-body overflow-x-auto p-0">
        <table className="table-sm table">
          <thead>
            <tr>
              <th>Amount</th>
              <th>Date</th>
              <th>Method</th>
              <th>Reason</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {refunds.map((refund) => (
              <tr key={refund.id}>
                <td className="font-medium">${refund.amount.toFixed(2)}</td>
                <td>{new Date(refund.refunded_at).toLocaleDateString()}</td>
                <td className="capitalize">{refund.method ?? "—"}</td>
                <td className="text-base-content/60">{refund.reason?.replace(/_/g, " ") ?? "—"}</td>
                <td className="text-right">
                  <LinkRefundDialog
                    refund={refund}
                    members={members}
                    actions={actions}
                    onLinked={() => router.refresh()}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
