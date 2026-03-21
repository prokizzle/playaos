import { and, count, eq, sql } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { budgetItems, duesSummary, memberCampYears, vendorPayments, vendors } from "@/lib/drizzle/schema/schema";

interface YearSummaryCardsProps {
  orgId: string;
  year: number;
}

export async function YearSummaryCards({ orgId, year }: YearSummaryCardsProps) {
  const [duesRows, budgetData, vendorData, memberData] = await Promise.all([
    // Dues revenue — use the duesSummary view which already aggregates by type
    db
      .select({
        totalCollected: duesSummary.totalCollected,
        paymentCount: duesSummary.paymentCount,
      })
      .from(duesSummary)
      .where(and(eq(duesSummary.year, year), eq(duesSummary.orgId, orgId))),

    // Budget totals — use Drizzle column refs
    db
      .select({
        totalBudgeted: sql<string>`coalesce(sum(${budgetItems.estimatedAmount}::numeric), 0)`,
        totalSpent: sql<string>`coalesce(sum(coalesce(${budgetItems.actualAmount}, '0')::numeric), 0)`,
      })
      .from(budgetItems)
      .where(and(eq(budgetItems.year, year), eq(budgetItems.orgId, orgId)))
      .then((r) => r[0]),

    // Vendor totals — filter outstanding to pending/overdue only (exclude cancelled)
    db
      .select({
        vendorCount: sql<number>`count(distinct ${vendors.id})`,
        totalPaid: sql<string>`coalesce(sum(case when ${vendorPayments.status} = 'paid' then ${vendorPayments.amount} else 0 end), 0)`,
        totalOutstanding: sql<string>`coalesce(sum(case when ${vendorPayments.status} in ('pending', 'overdue') then ${vendorPayments.amount} else 0 end), 0)`,
      })
      .from(vendors)
      .leftJoin(vendorPayments, eq(vendors.id, vendorPayments.vendorId))
      .where(and(eq(vendors.year, year), eq(vendors.orgId, orgId)))
      .then((r) => r[0]),

    // Member count for this year
    db
      .select({ value: count() })
      .from(memberCampYears)
      .where(and(eq(memberCampYears.year, year), eq(memberCampYears.orgId, orgId)))
      .then((r) => r[0]?.value ?? 0),
  ]);

  // Aggregate dues across all types
  const totalCollected = duesRows.reduce((sum, r) => sum + Number(r.totalCollected ?? 0), 0);
  const totalPaymentCount = duesRows.reduce((sum, r) => sum + Number(r.paymentCount ?? 0), 0);

  const totalBudgeted = Number(budgetData?.totalBudgeted ?? 0);
  const totalSpent = Number(budgetData?.totalSpent ?? 0);
  const budgetRemaining = totalBudgeted - totalSpent;
  const vendorPaid = Number(vendorData?.totalPaid ?? 0);
  const vendorOutstanding = Number(vendorData?.totalOutstanding ?? 0);

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <div className="stat rounded-box bg-base-200">
        <div className="stat-title">Dues Revenue</div>
        <div className="stat-value text-success">${totalCollected.toLocaleString()}</div>
        <div className="stat-desc">{totalPaymentCount} payments collected</div>
      </div>

      <div className="stat rounded-box bg-base-200">
        <div className="stat-title">Budget</div>
        <div className="stat-value">${totalBudgeted.toLocaleString()}</div>
        <div className="stat-desc">
          ${totalSpent.toLocaleString()} spent · ${budgetRemaining.toLocaleString()} remaining
        </div>
      </div>

      <div className="stat rounded-box bg-base-200">
        <div className="stat-title">Vendors</div>
        <div className="stat-value">${vendorPaid.toLocaleString()}</div>
        <div className="stat-desc">
          ${vendorOutstanding.toLocaleString()} outstanding · {vendorData?.vendorCount ?? 0} vendors
        </div>
      </div>

      <div className="stat rounded-box bg-base-200">
        <div className="stat-title">Members</div>
        <div className="stat-value">{memberData}</div>
        <div className="stat-desc">{totalPaymentCount} dues paid</div>
      </div>
    </div>
  );
}
