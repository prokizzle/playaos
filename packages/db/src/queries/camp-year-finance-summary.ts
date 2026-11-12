import { and, eq, inArray, sql } from "drizzle-orm";

import { dbAdmin } from "../client";
import { legacyCampYearDetails } from "../schema/event-migration";
import { events } from "../schema/events";
import { eventBudgetTotals, eventDuesSummary, eventVendorPaymentSummary } from "../schema/views";
import {
  type AnnualYearFinanceRollup,
  eventDuesPaymentIds,
  getAnnualYearFinanceRollups,
  type YearFinanceSummary,
} from "./finance-summary";

/** An event the camp-year rollup cannot place in any year. */
export interface UnplacedEvent {
  id: string;
  name: string;
}

export interface CampYearFinanceSummary extends YearFinanceSummary {
  /** The events whose money is included: every event whose own year is this one. */
  eventIds: string[];
  /** The org's events with no determinable year; none of them is in any year's totals. */
  eventsWithoutYear: UnplacedEvent[];
}

/** One event's finance figures, from the event finance views. */
export interface EventFinanceRollup {
  eventId: string;
  revenue: number;
  paymentCount: number;
  budgetTotal: number;
  budgetSpent: number;
  vendorPaid: number;
  vendorOutstanding: number;
  vendorIds: string[];
  /** Distinct collected dues payments, so a payment shared with the annual rows counts once. */
  paymentIds: string[];
}

/**
 * Each event's own year, as the product defines it (loadEventComparisonYear): its legacy camp-year
 * provenance, else its start-date year; null when it has neither.
 */
export async function getEventYearPlacements(orgId: string) {
  return dbAdmin
    .select({
      id: events.id,
      name: events.name,
      year: sql<
        number | null
      >`coalesce(${legacyCampYearDetails.sourceYear}, extract(year from ${events.startDate})::int)`,
    })
    .from(events)
    .leftJoin(
      legacyCampYearDetails,
      and(eq(legacyCampYearDetails.orgId, events.orgId), eq(legacyCampYearDetails.eventId, events.id)),
    )
    .where(eq(events.orgId, orgId));
}

async function eventRollups(orgId: string, eventIds: string[]): Promise<EventFinanceRollup[]> {
  if (eventIds.length === 0) return [];
  const [dues, payments, budget, vendorRows] = await Promise.all([
    dbAdmin
      .select({
        eventId: eventDuesSummary.eventId,
        revenue: sql<string>`coalesce(sum(${eventDuesSummary.totalCollected}), 0)::text`,
      })
      .from(eventDuesSummary)
      .where(and(eq(eventDuesSummary.orgId, orgId), inArray(eventDuesSummary.eventId, eventIds)))
      .groupBy(eventDuesSummary.eventId),
    eventDuesPaymentIds(orgId, eventIds),
    dbAdmin
      .select({
        eventId: eventBudgetTotals.eventId,
        budgetTotal: eventBudgetTotals.totalBudget,
        budgetSpent: eventBudgetTotals.totalSpent,
      })
      .from(eventBudgetTotals)
      .where(and(eq(eventBudgetTotals.orgId, orgId), inArray(eventBudgetTotals.eventId, eventIds))),
    dbAdmin
      .select({
        eventId: eventVendorPaymentSummary.eventId,
        vendorId: eventVendorPaymentSummary.vendorId,
        paid: eventVendorPaymentSummary.paidAmount,
        outstanding: eventVendorPaymentSummary.outstandingAmount,
      })
      .from(eventVendorPaymentSummary)
      .where(and(eq(eventVendorPaymentSummary.orgId, orgId), inArray(eventVendorPaymentSummary.eventId, eventIds))),
  ]);

  const duesByEvent = new Map(dues.map((row) => [row.eventId, row]));
  const paymentsByEvent = new Map(payments.map((row) => [row.eventId, row.paymentIds]));
  const budgetByEvent = new Map(budget.map((row) => [row.eventId, row]));
  const vendorsByEvent = groupBy(vendorRows, (row) => row.eventId);

  return eventIds.map((eventId) => {
    const eventDues = duesByEvent.get(eventId);
    const eventBudget = budgetByEvent.get(eventId);
    const eventVendors = vendorsByEvent.get(eventId) ?? [];
    const paymentIds = paymentsByEvent.get(eventId) ?? [];
    return {
      eventId,
      revenue: Number(eventDues?.revenue ?? 0),
      paymentCount: paymentIds.length,
      budgetTotal: Number(eventBudget?.budgetTotal ?? 0),
      budgetSpent: Number(eventBudget?.budgetSpent ?? 0),
      vendorPaid: eventVendors.reduce((sum, row) => sum + Number(row.paid), 0),
      vendorOutstanding: eventVendors.reduce((sum, row) => sum + Number(row.outstanding), 0),
      vendorIds: eventVendors.map((row) => row.vendorId),
      paymentIds,
    };
  });
}

function groupBy<T, K>(rows: T[], key: (row: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const row of rows) {
    const group = groups.get(key(row));
    if (group) group.push(row);
    else groups.set(key(row), [row]);
  }
  return groups;
}

/**
 * The whole camp year: the annual-only rollup plus every event of that year, each counted once.
 * Vendors are counted once across the annual year and its events. memberCount stays the annual
 * member_camp_years count (playa-0i3qp.11.3.22).
 */
export function combineCampYear(
  annual: AnnualYearFinanceRollup,
  eventsOfYear: EventFinanceRollup[],
  eventsWithoutYear: UnplacedEvent[],
): CampYearFinanceSummary {
  const sum = (pick: (row: EventFinanceRollup) => number) => eventsOfYear.reduce((total, row) => total + pick(row), 0);
  const vendorIds = new Set([...annual.vendorIds, ...eventsOfYear.flatMap((row) => row.vendorIds)]);
  const paymentIds = new Set([...annual.paymentIds, ...eventsOfYear.flatMap((row) => row.paymentIds)]);
  return {
    year: annual.year,
    revenue: annual.revenue + sum((row) => row.revenue),
    paymentCount: paymentIds.size,
    budgetTotal: annual.budgetTotal + sum((row) => row.budgetTotal),
    budgetSpent: annual.budgetSpent + sum((row) => row.budgetSpent),
    vendorPaid: annual.vendorPaid + sum((row) => row.vendorPaid),
    vendorOutstanding: annual.vendorOutstanding + sum((row) => row.vendorOutstanding),
    vendorCount: vendorIds.size,
    memberCount: annual.memberCount,
    eventIds: eventsOfYear.map((row) => row.eventId),
    eventsWithoutYear,
  };
}

/**
 * Whole-camp-year bookkeeping rollups for the lifecycle pages (bookkeeping, archive). Every event
 * whose own year matches is included, not only the mapped main event; an event with no year is in
 * no total and is returned in `eventsWithoutYear`. dbAdmin bypasses RLS: callers authorize a
 * finance admin of `orgId`.
 */
export async function getCampYearFinanceSummaries(orgId: string, years: number[]): Promise<CampYearFinanceSummary[]> {
  if (years.length === 0) return [];
  const [annual, placed] = await Promise.all([
    getAnnualYearFinanceRollups(orgId, years),
    getEventYearPlacements(orgId),
  ]);
  const eventsWithoutYear = placed.filter((row) => row.year === null).map(({ id, name }) => ({ id, name }));
  const wanted = new Set(years);
  const inYears = placed.filter((row) => row.year !== null && wanted.has(row.year));
  const rollups = await eventRollups(
    orgId,
    inYears.map((row) => row.id),
  );
  const yearOfEvent = new Map(inYears.map((row) => [row.id, row.year]));
  const rollupsByYear = groupBy(rollups, (row) => yearOfEvent.get(row.eventId));

  return annual.map((annualYear) =>
    combineCampYear(annualYear, rollupsByYear.get(annualYear.year) ?? [], eventsWithoutYear),
  );
}

export async function getCampYearFinanceSummary(orgId: string, year: number): Promise<CampYearFinanceSummary> {
  const [summary] = await getCampYearFinanceSummaries(orgId, [year]);
  if (!summary) throw new Error(`No camp-year finance summary for ${year}`);
  return summary;
}

/** The events of a camp year by the same placement as the year summary, with their names. */
export async function getCampYearEvents(orgId: string, year: number): Promise<UnplacedEvent[]> {
  const placed = await getEventYearPlacements(orgId);
  return placed.filter((row) => row.year === year).map(({ id, name }) => ({ id, name }));
}
