import { and, asc, eq, type SQL } from "drizzle-orm";

import { dbAdmin } from "../client";
import { budgetItems } from "../schema/vendors";
import { eventBudgetSummary, eventBudgetTotals } from "../schema/views";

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

/**
 * Reads organizer-only event budgets. This uses dbAdmin and bypasses RLS, so server-side callers must first
 * authorize an org admin and pass the selected org/event context.
 */
export async function getEventBudgetSummary(orgId: string, eventId: string) {
  return dbAdmin
    .select()
    .from(eventBudgetSummary)
    .where(and(eq(eventBudgetSummary.orgId, orgId), eq(eventBudgetSummary.eventId, eventId)))
    .orderBy(asc(eventBudgetSummary.category));
}

/** Fetch an event's overall budget, including zero totals when it has no budget items. */
export async function getEventBudgetTotals(orgId: string, eventId: string) {
  const [summary] = await dbAdmin
    .select()
    .from(eventBudgetTotals)
    .where(and(eq(eventBudgetTotals.orgId, orgId), eq(eventBudgetTotals.eventId, eventId)))
    .limit(1);

  return summary;
}
