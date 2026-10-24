import type { MemberDuesSummaryProps } from "@playaos/ui";

import { cn } from "./lib/cn.js";

const tones = {
  paid: "badge-success",
  partial: "badge-warning",
  unpaid: "badge-error",
  pending: "badge-warning",
  unknown: "badge-ghost",
};
const labels = {
  paid: "Paid",
  partial: "Partially paid",
  unpaid: "Unpaid",
  pending: "Pending",
  unknown: "Status unavailable",
};

/** Read-only presentation: provider launches and payment confirmation stay with the host. */
export function MemberDuesSummary({
  data,
  title = "Camp investment",
  currency = "USD",
  unavailableMessage = "Payment information is unavailable. Please try again later.",
  emptyMessage = "No dues on record.",
  footer,
  className,
  formatDate = (date) => new Date(date).toLocaleDateString(),
}: MemberDuesSummaryProps) {
  const money = (value: number | null | undefined) =>
    typeof value === "number" && Number.isFinite(value)
      ? new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 2 }).format(value)
      : "Unavailable";
  if (!data)
    return (
      <div role="status" className={cn("card bg-base-100 shadow", className)}>
        <div className="card-body">
          <h2 className="card-title">{title}</h2>
          <p>{unavailableMessage}</p>
        </div>
      </div>
    );
  return (
    <div className={cn("grid grid-cols-1 gap-6 md:grid-cols-2", className)}>
      <section className="card min-w-0 bg-base-100 shadow" aria-label={title}>
        <div className="card-body">
          <h2 className="card-title">{title}</h2>
          <div className="space-y-3">
            {!data.items.length && <p className="text-base-content/60">{emptyMessage}</p>}
            {data.items.map((item) => (
              <div key={item.id}>
                <div className="flex items-center justify-between gap-3">
                  <span>{item.label}</span>
                  <span className={cn("badge", tones[item.status])}>{labels[item.status]}</span>
                </div>
                {(item.amountOwed !== undefined || item.amountPaid !== undefined || item.balance !== undefined) && (
                  <dl className="mt-2 grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
                    {item.amountOwed !== undefined && (
                      <div>
                        <dt>Amount owed</dt>
                        <dd>{money(item.amountOwed)}</dd>
                      </div>
                    )}
                    {item.amountPaid !== undefined && (
                      <div>
                        <dt>Amount paid</dt>
                        <dd>{money(item.amountPaid)}</dd>
                      </div>
                    )}
                    {item.balance !== undefined && (
                      <div>
                        <dt>Balance</dt>
                        <dd>{money(item.balance)}</dd>
                      </div>
                    )}
                  </dl>
                )}
              </div>
            ))}
            <div className="divider my-1" />
            <div className="flex items-center justify-between">
              <span className="font-semibold">Total Paid</span>
              <span className="font-bold text-lg">{money(data.totalPaid)}</span>
            </div>
          </div>
          {data.items.some((item) => item.href && (item.status === "unpaid" || item.status === "partial")) && (
            <div className="mt-4 flex flex-wrap gap-2">
              {data.items
                .filter((item) => item.href && (item.status === "unpaid" || item.status === "partial"))
                .map((item, index) => (
                  <a
                    key={item.id}
                    href={item.href}
                    className={cn(
                      "btn",
                      item.actionVariant === "secondary" || (item.actionVariant === undefined && index > 0)
                        ? "btn-secondary"
                        : "btn-primary",
                    )}
                  >
                    {item.actionLabel ?? "Pay dues"}
                  </a>
                ))}
            </div>
          )}
          {footer}
        </div>
      </section>
      <section className="card min-w-0 bg-base-100 shadow" aria-label="Payment History">
        <div className="card-body">
          <h2 className="card-title">Payment History</h2>
          {!data.history.length ? (
            <p className="text-base-content/60">No payments recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Amount</th>
                    <th>Method</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.history.map((payment) => (
                    <tr key={payment.id}>
                      <td>{payment.paymentDate ? formatDate(payment.paymentDate) : "Unknown date"}</td>
                      <td className="font-medium">{money(payment.amount)}</td>
                      <td className="capitalize">{payment.paymentMethod?.replaceAll("_", " ") || "Unknown method"}</td>
                      <td>
                        <span
                          className={cn(
                            "badge",
                            payment.paymentStatus === "succeeded" ? "badge-primary" : "badge-secondary",
                          )}
                        >
                          {payment.paymentStatus ?? "Status unavailable"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
