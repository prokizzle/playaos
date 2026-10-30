import { and, eq, type SQL } from "drizzle-orm";

import { dbAdmin } from "../client";
import { budgetItems } from "../schema/vendors";

type BudgetItemFilters = {
  /** Filter by budget category. */
  category?: (typeof budgetItems.$inferSelect)["category"];
  /** Filter to a specific year. */
  year?: number;
  /** Filter to a specific event. */
  eventId?: string;
  /** Max rows to return (pagination). */
  limit?: number;
  /** Rows to skip (pagination). */
  offset?: number;
};

/** List budget line items with optional filters, scoped to org. */
export async function listBudgetItems(orgId: string, filters: BudgetItemFilters = {}) {
  const conditions: SQL[] = [eq(budgetItems.orgId, orgId)];

  if (filters.category !== undefined) conditions.push(eq(budgetItems.category, filters.category));
  if (filters.year !== undefined) conditions.push(eq(budgetItems.year, filters.year));
  if (filters.eventId !== undefined) conditions.push(eq(budgetItems.eventId, filters.eventId));

  return dbAdmin.query.budgetItems.findMany({
    where: and(...conditions),
    orderBy: [budgetItems.category, budgetItems.id],
    limit: filters.limit,
    offset: filters.offset,
  });
}

/** Get a single budget line item by ID, scoped to org. */
export async function getBudgetItemById(id: string, orgId: string) {
  return dbAdmin.query.budgetItems.findFirst({
    where: and(eq(budgetItems.id, id), eq(budgetItems.orgId, orgId)),
  });
}
