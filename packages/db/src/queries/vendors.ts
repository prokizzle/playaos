import { and, eq, type SQL } from "drizzle-orm";

import { dbAdmin } from "../client";
import { vendors } from "../schema/vendors";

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
