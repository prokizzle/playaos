import { and, asc, eq, type SQL } from "drizzle-orm";

import { dbAdmin } from "../client";
import { vendors } from "../schema/vendors";
import { eventVendorPaymentSummary } from "../schema/views";

type VendorFilters = {
  /** Filter by camp year. */
  year?: number;
  /** Filter by vendor type (contractor / on_playa). */
  vendorType?: string;
  /** Filter by service type. */
  serviceType?: (typeof vendors.$inferSelect)["serviceType"];
  /** Max rows to return (pagination). */
  limit?: number;
  /** Rows to skip (pagination). */
  offset?: number;
};

/** List vendors scoped to org. */
export async function listVendors(orgId: string, filters: VendorFilters = {}) {
  const conditions: SQL[] = [eq(vendors.orgId, orgId)];

  if (filters.year !== undefined) conditions.push(eq(vendors.year, filters.year));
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
