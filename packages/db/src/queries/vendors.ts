import { and, asc, eq, inArray, notInArray, or, type SQL } from "drizzle-orm";

import { dbAdmin } from "../client";
import { events } from "../schema/events";
import { vendorPayments, vendorQuotes, vendors } from "../schema/vendors";
import { eventVendorPaymentSummary } from "../schema/views";
import { eventInYear } from "./events";

type VendorFilters = {
  /** Filter by camp year. With `eventId`, the year whose not-yet-event-engaged vendors the event also shows. */
  year?: number;
  /**
   * Vendors engaged for one canonical event (ADR-132): those with a quote or payment for it.
   * Vendors are organization-owned and shared across events, so the event comes from that work.
   * With `year`, also that year's vendors with no event-attributed quote or payment yet, so a year
   * with one event keeps its annual list; a vendor engaged only for another event never matches.
   */
  eventId?: string;
  /** Filter by vendor type (contractor / on_playa). */
  vendorType?: string;
  /** Filter by service type. */
  serviceType?: (typeof vendors.$inferSelect)["serviceType"];
  /** Max rows to return (pagination). */
  limit?: number;
  /** Rows to skip (pagination). */
  offset?: number;
};

function vendorEngagedForEvent(orgId: string, eventId: string): SQL {
  const quoted = dbAdmin
    .select({ vendorId: vendorQuotes.vendorId })
    .from(vendorQuotes)
    .where(and(eq(vendorQuotes.orgId, orgId), eq(vendorQuotes.eventId, eventId)));
  const paid = dbAdmin
    .select({ vendorId: vendorPayments.vendorId })
    .from(vendorPayments)
    .where(and(eq(vendorPayments.orgId, orgId), eq(vendorPayments.eventId, eventId)));
  return or(inArray(vendors.id, quoted), inArray(vendors.id, paid)) as SQL;
}

/**
 * The year's vendors with no quote or payment attributed to an event of that year: annual, shared by
 * the year's events. Work for another year's event leaves the vendor in this year's annual set.
 */
function vendorUnattributedInYear(orgId: string, year: number): SQL {
  const yearEvents = dbAdmin
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.orgId, orgId), eventInYear(year)));
  const quoted = dbAdmin
    .select({ vendorId: vendorQuotes.vendorId })
    .from(vendorQuotes)
    .where(and(eq(vendorQuotes.orgId, orgId), inArray(vendorQuotes.eventId, yearEvents)));
  const paid = dbAdmin
    .select({ vendorId: vendorPayments.vendorId })
    .from(vendorPayments)
    .where(and(eq(vendorPayments.orgId, orgId), inArray(vendorPayments.eventId, yearEvents)));
  return and(eq(vendors.year, year), notInArray(vendors.id, quoted), notInArray(vendors.id, paid)) as SQL;
}

function vendorEventCondition(orgId: string, eventId: string, year: number | undefined): SQL {
  const engaged = vendorEngagedForEvent(orgId, eventId);
  return year === undefined ? engaged : (or(engaged, vendorUnattributedInYear(orgId, year)) as SQL);
}

/** List vendors scoped to org. */
export async function listVendors(orgId: string, filters: VendorFilters = {}) {
  const conditions: SQL[] = [eq(vendors.orgId, orgId)];

  if (filters.eventId !== undefined) conditions.push(vendorEventCondition(orgId, filters.eventId, filters.year));
  else if (filters.year !== undefined) conditions.push(eq(vendors.year, filters.year));
  if (filters.vendorType !== undefined) conditions.push(eq(vendors.vendorType, filters.vendorType));
  if (filters.serviceType !== undefined) conditions.push(eq(vendors.serviceType, filters.serviceType));

  return dbAdmin.query.vendors.findMany({
    where: and(...conditions),
    orderBy: [vendors.name, vendors.id],
    limit: filters.limit,
    offset: filters.offset,
  });
}

/** Get a single vendor by ID, scoped to org. */
export async function getVendorById(id: string, orgId: string) {
  return dbAdmin.query.vendors.findFirst({
    where: and(eq(vendors.id, id), eq(vendors.orgId, orgId)),
  });
}

/**
 * Reads organizer-only event vendor liabilities. This uses dbAdmin and bypasses RLS, so server-side callers must
 * first authorize an org admin and pass the selected org/event context.
 */
export async function getEventVendorPaymentSummary(orgId: string, eventId: string) {
  return dbAdmin
    .select()
    .from(eventVendorPaymentSummary)
    .where(and(eq(eventVendorPaymentSummary.orgId, orgId), eq(eventVendorPaymentSummary.eventId, eventId)))
    .orderBy(asc(eventVendorPaymentSummary.vendorName), asc(eventVendorPaymentSummary.vendorId));
}
