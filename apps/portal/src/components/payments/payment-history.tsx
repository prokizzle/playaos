import { Card } from "@playaos/ui-kit";

interface Payment {
  id: string;
  amount: number;
  payment_method: string;
  payment_status: string;
  /** Null when the provider recorded no date; rendered as a placeholder. */
  payment_date: string | null;
}

const NO_DATE = "—";

function formatPaymentDate(value: string | null): string {
  if (!value) return NO_DATE;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? NO_DATE : date.toLocaleDateString();
}

interface PaymentHistoryProps {
  payments: Payment[];
}

export function PaymentHistory({ payments }: PaymentHistoryProps) {
  if (payments.length === 0) {
    return (
      <Card title="Payment History">
        <p className="text-base-content/60">No payments recorded yet.</p>
      </Card>
    );
  }

  return (
    <Card title="Payment History">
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
            {payments.map((payment) => (
              <tr key={payment.id}>
                <td>{formatPaymentDate(payment.payment_date)}</td>
                <td className="font-medium">${payment.amount.toFixed(2)}</td>
                <td className="capitalize">{payment.payment_method?.replace("_", " ") || "N/A"}</td>
                <td>
                  <span
                    className={`badge ${payment.payment_status === "succeeded" ? "badge-primary" : "badge-secondary"}`}
                  >
                    {payment.payment_status}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
