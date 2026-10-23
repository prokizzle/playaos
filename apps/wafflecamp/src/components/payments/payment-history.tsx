interface Payment {
  id: string;
  amount: number;
  payment_method: string;
  payment_status: string;
  payment_date: string | null;
}

interface PaymentHistoryProps {
  payments: Payment[];
}

export function PaymentHistory({ payments }: PaymentHistoryProps) {
  if (payments.length === 0) {
    return (
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Payment History</h2>
          <p className="text-base-content/60">No payments recorded yet.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body">
        <h2 className="card-title">Payment History</h2>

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
                  <td>{payment.payment_date ? new Date(payment.payment_date).toLocaleDateString() : "Unknown date"}</td>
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
      </div>
    </div>
  );
}
