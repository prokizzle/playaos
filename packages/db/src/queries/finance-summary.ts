import { and, eq, sql } from "drizzle-orm";

import { dbAdmin } from "../client";
import { memberCampYears } from "../schema/camp-years";
import { budgetItems, vendorPayments, vendors } from "../schema/vendors";
import { duesSummary } from "../schema/views";

export interface YearFinanceSummary {
  year: number;
  revenue: number;
  paymentCount: number;
  budgetTotal: number;
  budgetSpent: number;
  vendorPaid: number;
  vendorOutstanding: number;
  vendorCount: number;
  memberCount: number;
}

/** Bookkeeping rollup for a single camp year: dues revenue, budget, vendor spend, member count. */
export async function getYearFinanceSummary(orgId: string, year: number): Promise<YearFinanceSummary> {
  const [duesRows, budgetData, vendorData, memberCount] = await Promise.all([
    dbAdmin
      .select({ totalCollected: duesSummary.totalCollected, paymentCount: duesSummary.paymentCount })
      .from(duesSummary)
      .where(and(eq(duesSummary.year, year), eq(duesSummary.orgId, orgId))),

    dbAdmin
      .select({
        totalBudgeted: sql<string>`coalesce(sum(${budgetItems.estimatedAmount}::numeric), 0)`,
        totalSpent: sql<string>`coalesce(sum(coalesce(${budgetItems.actualAmount}, '0')::numeric), 0)`,
      })
      .from(budgetItems)
      .where(and(eq(budgetItems.year, year), eq(budgetItems.orgId, orgId)))
      .then((r) => r[0]),

    dbAdmin
      .select({
        vendorCount: sql<number>`count(distinct ${vendors.id})::int`,
        totalPaid: sql<string>`coalesce(sum(case when ${vendorPayments.status} = 'paid' then ${vendorPayments.amount} else 0 end), 0)`,
        totalOutstanding: sql<string>`coalesce(sum(case when ${vendorPayments.status} in ('pending', 'overdue') then ${vendorPayments.amount} else 0 end), 0)`,
      })
      .from(vendors)
      .leftJoin(vendorPayments, and(eq(vendors.id, vendorPayments.vendorId), eq(vendorPayments.orgId, orgId)))
      .where(and(eq(vendors.year, year), eq(vendors.orgId, orgId)))
      .then((r) => r[0]),

    dbAdmin
      .select({ value: sql<number>`count(*)::int` })
      .from(memberCampYears)
      .where(and(eq(memberCampYears.year, year), eq(memberCampYears.orgId, orgId)))
      .then((r) => r[0]?.value ?? 0),
  ]);

  return {
    year,
    revenue: duesRows.reduce((sum, r) => sum + Number(r.totalCollected ?? 0), 0),
    paymentCount: duesRows.reduce((sum, r) => sum + Number(r.paymentCount ?? 0), 0),
    budgetTotal: Number(budgetData?.totalBudgeted ?? 0),
    budgetSpent: Number(budgetData?.totalSpent ?? 0),
    vendorPaid: Number(vendorData?.totalPaid ?? 0),
    vendorOutstanding: Number(vendorData?.totalOutstanding ?? 0),
    vendorCount: vendorData?.vendorCount ?? 0,
    memberCount,
  };
}
