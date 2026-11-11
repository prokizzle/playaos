import { and, asc, eq, inArray, isNull, or, type SQL } from "drizzle-orm";

import { dbAdmin } from "../client";
import { budgetItems, vendorPayments, vendors } from "../schema/vendors";
import { getCampYearEvents, type UnplacedEvent } from "./camp-year-finance-summary";
import { listYearDuesLines, type YearDuesLine } from "./finance-summary";

/**
 * The rows behind a camp year's bookkeeping, for the year export (playa-0i3qp.11.3.23). Each source
 * follows the year summary cards' membership rule: the year's annual rows (event_id IS NULL) plus
 * the rows of every event of the camp year, each once. So the export's totals reconcile with
 * `getCampYearFinanceSummary`. dbAdmin bypasses RLS: callers authorize a finance admin of `orgId`.
 */
export interface CampYearLedger {
  /** The events of the camp year, by the summary's placement rule. */
  events: UnplacedEvent[];
  duesLines: YearDuesLine[];
  budgetLines: Pick<
    typeof budgetItems.$inferSelect,
    "id" | "eventId" | "category" | "description" | "estimatedAmount" | "actualAmount" | "notes"
  >[];
  vendorPayments: Pick<
    typeof vendorPayments.$inferSelect,
    "id" | "eventId" | "vendorId" | "amount" | "description" | "status" | "paidDate"
  >[];
  /** The year's vendors plus any vendor paid by an event of the year: the cards' vendor count. */
  vendors: Pick<
    typeof vendors.$inferSelect,
    "id" | "name" | "serviceType" | "contactName" | "contactEmail" | "vendorType"
  >[];
}

/** An annual row of the year, or a row of one of the year's events. */
function inCampYear(annual: SQL | undefined, ofEvents: SQL, eventIds: string[]): SQL | undefined {
  return eventIds.length > 0 ? or(annual, ofEvents) : annual;
}

function budgetLines(orgId: string, year: number, eventIds: string[]) {
  const annual = and(eq(budgetItems.year, year), isNull(budgetItems.eventId));
  return dbAdmin
    .select({
      id: budgetItems.id,
      eventId: budgetItems.eventId,
      category: budgetItems.category,
      description: budgetItems.description,
      estimatedAmount: budgetItems.estimatedAmount,
      actualAmount: budgetItems.actualAmount,
      notes: budgetItems.notes,
    })
    .from(budgetItems)
    .where(and(eq(budgetItems.orgId, orgId), inCampYear(annual, inArray(budgetItems.eventId, eventIds), eventIds)))
    .orderBy(asc(budgetItems.category), asc(budgetItems.description), asc(budgetItems.id));
}

/** Annual payments are a year vendor's payments with no event; event payments need no vendor year. */
function yearVendorPayments(orgId: string, year: number, eventIds: string[]) {
  const annual = and(eq(vendors.year, year), isNull(vendorPayments.eventId));
  return dbAdmin
    .select({
      id: vendorPayments.id,
      eventId: vendorPayments.eventId,
      vendorId: vendorPayments.vendorId,
      amount: vendorPayments.amount,
      description: vendorPayments.description,
      status: vendorPayments.status,
      paidDate: vendorPayments.paidDate,
    })
    .from(vendorPayments)
    .innerJoin(vendors, and(eq(vendors.orgId, vendorPayments.orgId), eq(vendors.id, vendorPayments.vendorId)))
    .where(
      and(eq(vendorPayments.orgId, orgId), inCampYear(annual, inArray(vendorPayments.eventId, eventIds), eventIds)),
    )
    .orderBy(asc(vendorPayments.paidDate), asc(vendorPayments.id));
}

function yearVendors(orgId: string, year: number, paidVendorIds: string[]) {
  const ofYear = eq(vendors.year, year);
  return dbAdmin
    .select({
      id: vendors.id,
      name: vendors.name,
      serviceType: vendors.serviceType,
      contactName: vendors.contactName,
      contactEmail: vendors.contactEmail,
      vendorType: vendors.vendorType,
    })
    .from(vendors)
    .where(
      and(eq(vendors.orgId, orgId), paidVendorIds.length > 0 ? or(ofYear, inArray(vendors.id, paidVendorIds)) : ofYear),
    )
    .orderBy(asc(vendors.name), asc(vendors.id));
}

export async function getCampYearLedger(orgId: string, year: number): Promise<CampYearLedger> {
  const events = await getCampYearEvents(orgId, year);
  const eventIds = events.map((event) => event.id);
  const [duesLines, budget, payments] = await Promise.all([
    listYearDuesLines(orgId, year, eventIds),
    budgetLines(orgId, year, eventIds),
    yearVendorPayments(orgId, year, eventIds),
  ]);
  const eventVendorIds = [...new Set(payments.filter((row) => row.eventId !== null).map((row) => row.vendorId))];
  const vendorRows = await yearVendors(orgId, year, eventVendorIds);
  return { events, duesLines, budgetLines: budget, vendorPayments: payments, vendors: vendorRows };
}
