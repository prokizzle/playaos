import { Button } from "@playaos/ui-kit";

interface PaymentSummaryProps {
  member: {
    amount_owed: number;
    amount_paid: number;
    payment_status: string;
    fee_tier_name: string;
    pricing_window: string;
    discount_applied: number;
  };
  givebutterUrl: string;
}

export function PaymentSummary({ member, givebutterUrl }: PaymentSummaryProps) {
  const balance = member.amount_owed - member.amount_paid;

  const statusColors: Record<string, string> = {
    paid: "badge-primary",
    partial: "badge-secondary",
    unpaid: "badge-error",
    scholarship: "badge-outline",
  };

  return (
    <div className="card bg-base-100 shadow-sm">
      <div className="card-body">
        <div className="flex items-center justify-between">
          <h2 className="card-title">Payment Summary</h2>
          <span className={`badge ${statusColors[member.payment_status] || "badge-outline"}`}>
            {member.payment_status.charAt(0).toUpperCase() + member.payment_status.slice(1)}
          </span>
        </div>
        <p className="text-base-content/60 text-sm">
          {member.fee_tier_name} • {member.pricing_window}
        </p>

        <div className="mt-4 grid grid-cols-3 gap-4 text-center">
          <div>
            <p className="font-bold text-2xl">${member.amount_owed.toFixed(2)}</p>
            <p className="text-base-content/60 text-sm">Total Due</p>
          </div>
          <div>
            <p className="font-bold text-2xl text-success">${member.amount_paid.toFixed(2)}</p>
            <p className="text-base-content/60 text-sm">Paid</p>
          </div>
          <div>
            <p className={`font-bold text-2xl ${balance > 0 ? "text-error" : "text-success"}`}>${balance.toFixed(2)}</p>
            <p className="text-base-content/60 text-sm">Balance</p>
          </div>
        </div>

        {member.discount_applied > 0 && (
          <p className="text-center text-base-content/60 text-sm">
            Includes ${member.discount_applied.toFixed(2)} discount
          </p>
        )}

        {balance > 0 && (
          <Button asChild variant="primary" className="mt-4 w-full">
            <a href={givebutterUrl} target="_blank" rel="noopener noreferrer">
              Pay Now
            </a>
          </Button>
        )}
      </div>
    </div>
  );
}
