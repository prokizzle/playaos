import { getYearFinancialSummary } from "@playa-os/portal-data/queries/year-financial-summary";

interface YearSummaryCardsProps {
  orgId: string;
  year: number;
}

export async function YearSummaryCards({ orgId, year }: YearSummaryCardsProps) {
  const summary = await getYearFinancialSummary(orgId, year);

  const budgetRemaining = summary.budgetTotal - summary.budgetSpent;

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <div className="stat rounded-box bg-base-200">
        <div className="stat-title">Dues Revenue</div>
        <div className="stat-value text-success">${summary.revenue.toLocaleString()}</div>
        <div className="stat-desc">{summary.paymentCount} payments collected</div>
      </div>

      <div className="stat rounded-box bg-base-200">
        <div className="stat-title">Budget</div>
        <div className="stat-value">${summary.budgetTotal.toLocaleString()}</div>
        <div className="stat-desc">
          ${summary.budgetSpent.toLocaleString()} spent · ${budgetRemaining.toLocaleString()} remaining
        </div>
      </div>

      <div className="stat rounded-box bg-base-200">
        <div className="stat-title">Vendors</div>
        <div className="stat-value">${summary.vendorPaid.toLocaleString()}</div>
        <div className="stat-desc">
          ${summary.vendorOutstanding.toLocaleString()} outstanding · {summary.vendorCount} vendors
        </div>
      </div>

      <div className="stat rounded-box bg-base-200">
        <div className="stat-title">Members</div>
        <div className="stat-value">{summary.memberCount}</div>
        <div className="stat-desc">{summary.paymentCount} dues paid</div>
      </div>
    </div>
  );
}
