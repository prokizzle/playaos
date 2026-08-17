import { dbAdmin } from "@playa-os/db/client";
import { budgetItems, duesSummary, memberCampYears, vendorPayments, vendors } from "@playa-os/db/schema";
import { and, count, eq, inArray, sql } from "drizzle-orm";

export interface YearFinancialSummary {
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

/**
 * Get financial summary for a single year.
 * Used by YearSummaryCards and archive detail page.
 */
export async function getYearFinancialSummary(orgId: string, year: number): Promise<YearFinancialSummary> {
  const [duesRows, budgetData, vendorData, memberData] = await Promise.all([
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
        vendorCount: sql<number>`count(distinct ${vendors.id})`,
        totalPaid: sql<string>`coalesce(sum(case when ${vendorPayments.status} = 'paid' then ${vendorPayments.amount} else 0 end), 0)`,
        totalOutstanding: sql<string>`coalesce(sum(case when ${vendorPayments.status} in ('pending', 'overdue') then ${vendorPayments.amount} else 0 end), 0)`,
      })
      .from(vendors)
      .leftJoin(vendorPayments, and(eq(vendors.id, vendorPayments.vendorId), eq(vendorPayments.orgId, orgId)))
      .where(and(eq(vendors.year, year), eq(vendors.orgId, orgId)))
      .then((r) => r[0]),

    dbAdmin
      .select({ value: count() })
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
    memberCount: memberData,
  };
}

/**
 * Get financial summaries for multiple years in batch.
 * Reduces query count from 3N to a fixed number regardless of year count.
 */
export async function getYearFinancialSummaries(orgId: string, years: number[]): Promise<YearFinancialSummary[]> {
  if (years.length === 0) return [];

  const [duesRows, budgetRows, vendorRows, memberRows] = await Promise.all([
    dbAdmin
      .select({
        year: duesSummary.year,
        totalCollected: duesSummary.totalCollected,
        paymentCount: duesSummary.paymentCount,
      })
      .from(duesSummary)
      .where(and(inArray(duesSummary.year, years), eq(duesSummary.orgId, orgId))),

    dbAdmin
      .select({
        year: budgetItems.year,
        totalBudgeted: sql<string>`coalesce(sum(${budgetItems.estimatedAmount}::numeric), 0)`,
        totalSpent: sql<string>`coalesce(sum(coalesce(${budgetItems.actualAmount}, '0')::numeric), 0)`,
      })
      .from(budgetItems)
      .where(and(inArray(budgetItems.year, years), eq(budgetItems.orgId, orgId)))
      .groupBy(budgetItems.year),

    dbAdmin
      .select({
        year: vendors.year,
        vendorCount: sql<number>`count(distinct ${vendors.id})`,
        totalPaid: sql<string>`coalesce(sum(case when ${vendorPayments.status} = 'paid' then ${vendorPayments.amount} else 0 end), 0)`,
        totalOutstanding: sql<string>`coalesce(sum(case when ${vendorPayments.status} in ('pending', 'overdue') then ${vendorPayments.amount} else 0 end), 0)`,
      })
      .from(vendors)
      .leftJoin(vendorPayments, and(eq(vendors.id, vendorPayments.vendorId), eq(vendorPayments.orgId, orgId)))
      .where(and(inArray(vendors.year, years), eq(vendors.orgId, orgId)))
      .groupBy(vendors.year),

    dbAdmin
      .select({
        year: memberCampYears.year,
        value: count(),
      })
      .from(memberCampYears)
      .where(and(inArray(memberCampYears.year, years), eq(memberCampYears.orgId, orgId)))
      .groupBy(memberCampYears.year),
  ]);

  // Build lookup maps
  const duesByYear = new Map<number, { revenue: number; paymentCount: number }>();
  for (const r of duesRows) {
    const yr = r.year ?? 0;
    const existing = duesByYear.get(yr) ?? { revenue: 0, paymentCount: 0 };
    existing.revenue += Number(r.totalCollected ?? 0);
    existing.paymentCount += Number(r.paymentCount ?? 0);
    duesByYear.set(yr, existing);
  }

  const budgetByYear = new Map(budgetRows.map((r) => [r.year, r]));
  const vendorByYear = new Map(vendorRows.map((r) => [r.year, r]));
  const memberByYear = new Map(memberRows.map((r) => [r.year, r.value]));

  return years.map((year) => {
    const dues = duesByYear.get(year);
    const budget = budgetByYear.get(year);
    const vendor = vendorByYear.get(year);

    return {
      year,
      revenue: dues?.revenue ?? 0,
      paymentCount: dues?.paymentCount ?? 0,
      budgetTotal: Number(budget?.totalBudgeted ?? 0),
      budgetSpent: Number(budget?.totalSpent ?? 0),
      vendorPaid: Number(vendor?.totalPaid ?? 0),
      vendorOutstanding: Number(vendor?.totalOutstanding ?? 0),
      vendorCount: vendor?.vendorCount ?? 0,
      memberCount: memberByYear.get(year) ?? 0,
    };
  });
}
