import { and, eq, inArray, isNull, or, type SQL, sql } from "drizzle-orm";

import { dbAdmin } from "../client";
import { memberCampYears } from "../schema/camp-years";
import { duesPayments, payments } from "../schema/payments";
import { budgetItems, vendorPayments, vendors } from "../schema/vendors";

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

/**
 * An annual summary plus the year's vendor and payment ids, so a camp-year rollup can count each
 * vendor and each payment once across the annual rows and the year's events.
 */
export interface AnnualYearFinanceRollup extends YearFinanceSummary {
  vendorIds: string[];
  paymentIds: string[];
}

/** The fee tier name a dues line's dues type pays for, as dues_summary and event_dues_summary map it. */
const DUES_TIER_NAME = sql`CASE ${duesPayments.duesType}::text
  WHEN 'base_dues' THEN 'base_dues'
  WHEN 'standard_dues' THEN 'standard'
  WHEN 'supporter_dues' THEN 'supporter'
  WHEN 'patron_dues' THEN 'patron'
END`;

/**
 * An annual dues line counts when its dues type has an active annual tier for that year, or it is a
 * donation or "other" line: the dues_summary rule, restricted to event_id IS NULL (playa-0i3qp.11.3.22).
 */
const ANNUAL_TIER_EXISTS = sql`EXISTS (
  SELECT 1 FROM public.fee_tiers ft
  WHERE ft.org_id = ${duesPayments.orgId}
    AND ft.year = ${duesPayments.year}
    AND ft.event_id IS NULL
    AND ft.is_active = true
    AND ft.name = ${DUES_TIER_NAME}
)`;

/** An event dues line counts when its event has an active same-named tier: the event_dues_summary rule. */
const EVENT_TIER_EXISTS = sql`EXISTS (
  SELECT 1 FROM public.fee_tiers ft
  WHERE ft.org_id = ${duesPayments.orgId}
    AND ft.event_id = ${duesPayments.eventId}
    AND ft.is_active = true
    AND ft.name = ${DUES_TIER_NAME}
)`;

/**
 * A collected dues line: its payment succeeded and nothing is refunded, and it is a donation, an
 * "other" line, or a line whose tier exists. paymentCount counts the distinct payments behind these
 * lines, not the lines: one checkout can carry several dues lines.
 */
function collectedDuesLine(tierExists: SQL) {
  return and(
    eq(payments.paymentStatus, "succeeded"),
    isNull(payments.refundedAt),
    eq(duesPayments.refunded, false),
    or(inArray(duesPayments.duesType, ["donation", "other"]), tierExists),
  );
}

const paymentJoin = and(eq(payments.id, duesPayments.paymentId), eq(payments.orgId, duesPayments.orgId));
const distinctPaymentIds = sql<string[]>`coalesce(array_agg(distinct ${duesPayments.paymentId}), '{}')`;

/** Each event's distinct collected dues payment ids (the event half of the paymentCount rule). */
export function eventDuesPaymentIds(orgId: string, eventIds: string[]) {
  return dbAdmin
    .select({ eventId: duesPayments.eventId, paymentIds: distinctPaymentIds })
    .from(duesPayments)
    .innerJoin(payments, paymentJoin)
    .where(
      and(eq(duesPayments.orgId, orgId), inArray(duesPayments.eventId, eventIds), collectedDuesLine(EVENT_TIER_EXISTS)),
    )
    .groupBy(duesPayments.eventId);
}

/** One dues line of a camp year, with whether the year's revenue counts it. */
export interface YearDuesLine
  extends Pick<
    typeof duesPayments.$inferSelect,
    "id" | "userId" | "eventId" | "description" | "duesType" | "total" | "createdAt" | "refunded"
  > {
  /** Counted in the year's revenue: the same rule as the summary cards' revenue (collectedDuesLine). */
  collected: boolean;
}

/**
 * Every dues line of a camp year: the year's annual lines (event_id IS NULL) and the lines of the
 * given events, each once (playa-0i3qp.11.3.23). `collected` applies the revenue rule of the line's
 * own half, so summing the collected lines gives the camp-year revenue.
 */
export function listYearDuesLines(orgId: string, year: number, eventIds: string[]): Promise<YearDuesLine[]> {
  const annualLine = and(eq(duesPayments.year, year), isNull(duesPayments.eventId));
  const inYear = eventIds.length > 0 ? or(annualLine, inArray(duesPayments.eventId, eventIds)) : annualLine;
  const collected = sql<boolean>`coalesce(CASE WHEN ${duesPayments.eventId} IS NULL
    THEN ${collectedDuesLine(ANNUAL_TIER_EXISTS)}
    ELSE ${collectedDuesLine(EVENT_TIER_EXISTS)} END, false)`;
  return dbAdmin
    .select({
      id: duesPayments.id,
      userId: duesPayments.userId,
      eventId: duesPayments.eventId,
      description: duesPayments.description,
      duesType: duesPayments.duesType,
      total: duesPayments.total,
      createdAt: duesPayments.createdAt,
      refunded: duesPayments.refunded,
      collected,
    })
    .from(duesPayments)
    .innerJoin(payments, paymentJoin)
    .where(and(eq(duesPayments.orgId, orgId), inYear))
    .orderBy(duesPayments.createdAt, duesPayments.id);
}

function annualDues(orgId: string, years: number[]) {
  return dbAdmin
    .select({
      year: duesPayments.year,
      revenue: sql<string>`coalesce(sum(${duesPayments.total}), 0)::text`,
      paymentIds: distinctPaymentIds,
    })
    .from(duesPayments)
    .innerJoin(payments, paymentJoin)
    .where(
      and(
        eq(duesPayments.orgId, orgId),
        inArray(duesPayments.year, years),
        isNull(duesPayments.eventId),
        collectedDuesLine(ANNUAL_TIER_EXISTS),
      ),
    )
    .groupBy(duesPayments.year);
}

function annualBudget(orgId: string, years: number[]) {
  return dbAdmin
    .select({
      year: budgetItems.year,
      totalBudgeted: sql<string>`coalesce(sum(${budgetItems.estimatedAmount}::numeric), 0)::text`,
      totalSpent: sql<string>`coalesce(sum(coalesce(${budgetItems.actualAmount}, '0')::numeric), 0)::text`,
    })
    .from(budgetItems)
    .where(and(eq(budgetItems.orgId, orgId), inArray(budgetItems.year, years), isNull(budgetItems.eventId)))
    .groupBy(budgetItems.year);
}

/** Vendors are year-scoped; only their payments with no event are annual money. */
function annualVendors(orgId: string, years: number[]) {
  return dbAdmin
    .select({
      year: vendors.year,
      vendorIds: sql<string[]>`array_agg(distinct ${vendors.id})`,
      totalPaid: sql<string>`coalesce(sum(case when ${vendorPayments.status} = 'paid' then ${vendorPayments.amount} else 0 end), 0)::text`,
      totalOutstanding: sql<string>`coalesce(sum(case when ${vendorPayments.status} in ('pending', 'overdue') then ${vendorPayments.amount} else 0 end), 0)::text`,
    })
    .from(vendors)
    .leftJoin(
      vendorPayments,
      and(eq(vendorPayments.vendorId, vendors.id), eq(vendorPayments.orgId, orgId), isNull(vendorPayments.eventId)),
    )
    .where(and(eq(vendors.orgId, orgId), inArray(vendors.year, years)))
    .groupBy(vendors.year);
}

function annualMembers(orgId: string, years: number[]) {
  return dbAdmin
    .select({ year: memberCampYears.year, value: sql<number>`count(*)::int` })
    .from(memberCampYears)
    .where(and(eq(memberCampYears.orgId, orgId), inArray(memberCampYears.year, years)))
    .groupBy(memberCampYears.year);
}

function byYear<T extends { year: number | null }>(rows: T[]): Map<number, T> {
  return new Map(rows.flatMap((row) => (row.year === null ? [] : [[row.year, row] as const])));
}

/**
 * Annual-only bookkeeping rollups (playa-0i3qp.11.3.22): event_id IS NULL on every source. Dues come
 * from the dues lines directly, not dues_summary, which has no event filter. memberCount is
 * member_camp_years for the year. One fixed set of queries for any number of years.
 */
export async function getAnnualYearFinanceRollups(orgId: string, years: number[]): Promise<AnnualYearFinanceRollup[]> {
  if (years.length === 0) return [];
  const [dues, budget, vendorRows, members] = await Promise.all([
    annualDues(orgId, years),
    annualBudget(orgId, years),
    annualVendors(orgId, years),
    annualMembers(orgId, years),
  ]);
  const duesByYear = byYear(dues);
  const budgetByYear = byYear(budget);
  const vendorsByYear = byYear(vendorRows);
  const membersByYear = byYear(members);

  return years.map((year) => {
    const vendor = vendorsByYear.get(year);
    const vendorIds = vendor?.vendorIds ?? [];
    const paymentIds = duesByYear.get(year)?.paymentIds ?? [];
    return {
      year,
      revenue: Number(duesByYear.get(year)?.revenue ?? 0),
      paymentCount: paymentIds.length,
      budgetTotal: Number(budgetByYear.get(year)?.totalBudgeted ?? 0),
      budgetSpent: Number(budgetByYear.get(year)?.totalSpent ?? 0),
      vendorPaid: Number(vendor?.totalPaid ?? 0),
      vendorOutstanding: Number(vendor?.totalOutstanding ?? 0),
      vendorCount: vendorIds.length,
      memberCount: membersByYear.get(year)?.value ?? 0,
      vendorIds,
      paymentIds,
    };
  });
}

/** The annual-only rollup for one year: what an annual-scope API read reports. */
export async function getAnnualYearFinanceSummary(orgId: string, year: number): Promise<YearFinanceSummary> {
  const [rollup] = await getAnnualYearFinanceRollups(orgId, [year]);
  const { vendorIds: _vendorIds, paymentIds: _paymentIds, ...summary } = rollup ?? emptyAnnualYearFinanceRollup(year);
  return summary;
}

export function emptyAnnualYearFinanceRollup(year: number): AnnualYearFinanceRollup {
  return {
    year,
    revenue: 0,
    paymentCount: 0,
    budgetTotal: 0,
    budgetSpent: 0,
    vendorPaid: 0,
    vendorOutstanding: 0,
    vendorCount: 0,
    memberCount: 0,
    vendorIds: [],
    paymentIds: [],
  };
}
