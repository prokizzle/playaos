import { and, eq, type SQL } from "drizzle-orm";

import { dbAdmin } from "../client";
import { inventoryItems } from "../schema/inventory";

type InventoryItemFilters = {
  /** Filter by category. */
  category?: (typeof inventoryItems.$inferSelect)["category"];
  /** Filter by storage location. */
  locationId?: string;
  /** Filter to a specific year. */
  year?: number;
  /** Max rows to return (pagination). */
  limit?: number;
  /** Rows to skip (pagination). */
  offset?: number;
};

/** List camp-owned inventory items with optional filters, scoped to org. */
export async function listInventoryItems(orgId: string, filters: InventoryItemFilters = {}) {
  const conditions: SQL[] = [eq(inventoryItems.orgId, orgId)];

  if (filters.category !== undefined) conditions.push(eq(inventoryItems.category, filters.category));
  if (filters.locationId !== undefined) conditions.push(eq(inventoryItems.locationId, filters.locationId));
  if (filters.year !== undefined) conditions.push(eq(inventoryItems.year, filters.year));

  return dbAdmin.query.inventoryItems.findMany({
    where: and(...conditions),
    with: {
      inventoryLocation: { columns: { id: true, name: true, slug: true } },
    },
    orderBy: [inventoryItems.name, inventoryItems.id],
    limit: filters.limit,
    offset: filters.offset,
  });
}

/** Get a single inventory item by ID, including its location, scoped to org. */
export async function getInventoryItemById(id: string, orgId: string) {
  return dbAdmin.query.inventoryItems.findFirst({
    where: and(eq(inventoryItems.id, id), eq(inventoryItems.orgId, orgId)),
    with: {
      inventoryLocation: { columns: { id: true, name: true, slug: true } },
    },
  });
}
