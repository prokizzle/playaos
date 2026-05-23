"use client";

import { format, isValid } from "date-fns";

// `new Date(<bad-string>)` returns an Invalid Date and date-fns format() will
// throw, taking the whole row render down. Guard once.
function safeFormatDate(value: string | null): string {
  if (!value) return "-";
  const d = new Date(value);
  return isValid(d) ? format(d, "MMM d, yyyy") : "-";
}

interface Transaction {
  id: string;
  date: string | null;
  memberName: string;
  memberEmail: string;
  description: string | null;
  duesType: string | null;
  amount: number;
  paymentMethod: string;
  status: string;
  paidByName?: string | null;
}

interface TransactionsTableProps {
  transactions: Transaction[];
}

const duesTypeLabels: Record<string, string> = {
  base_dues: "Base Dues",
  rv_30amp: "RV 30A",
  rv_50amp: "RV 50A",
  donation: "Donation",
  other: "Other",
};

const duesTypeBadgeColors: Record<string, string> = {
  base_dues: "badge-primary",
  rv_30amp: "badge-info",
  rv_50amp: "badge-warning",
  donation: "badge-success",
  other: "badge-ghost",
};

export function TransactionsTable({ transactions }: TransactionsTableProps) {
  if (transactions.length === 0) {
    return <div className="py-8 text-center text-base-content/60">No transactions recorded yet</div>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="table">
        <thead>
          <tr>
            <th>Date</th>
            <th>Member</th>
            <th>Type</th>
            <th>Description</th>
            <th className="text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {transactions.map((tx) => (
            <tr key={tx.id}>
              <td className="whitespace-nowrap">{safeFormatDate(tx.date)}</td>
              <td>
                <div>
                  <p className="font-medium">{tx.memberName}</p>
                  <p className="text-base-content/60 text-sm">{tx.memberEmail}</p>
                  {tx.paidByName && <span className="badge badge-outline badge-sm mt-1">Paid by {tx.paidByName}</span>}
                </div>
              </td>
              <td>
                <span className={`badge badge-sm ${duesTypeBadgeColors[tx.duesType || "other"] || "badge-ghost"}`}>
                  {duesTypeLabels[tx.duesType || "other"] || tx.duesType || "Other"}
                </span>
              </td>
              <td className="max-w-xs truncate text-base-content/80">{tx.description || "-"}</td>
              <td className="text-right font-medium text-success">${tx.amount.toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
