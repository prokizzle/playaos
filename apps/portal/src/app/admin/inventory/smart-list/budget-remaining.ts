import { dbAdmin } from "@playa-os/db/client";
import { getEventBudgetTotals } from "@playa-os/db/queries";
import { budgetItems } from "@playa-os/db/schema";
import { and, eq, isNull, sql } from "drizzle-orm";

import type { RenderableEventScope } from "@/lib/request-event-scope";

/**
 * The budget left in the rendered scope (ADR-132, playa-0i3qp.11.2.26), as the budget page reads it:
 * the event's totals, or the annual rows of the scope's year. Not the legacy `budget_totals` view,
 * which groups by year alone and so also counts event rows that carry a year.
 */
export async function loadBudgetRemaining(orgId: string, scope: RenderableEventScope): Promise<number> {
  if (scope.kind === "event") {
    const totals = await getEventBudgetTotals(orgId, scope.event.id);
    return Number(totals?.remaining ?? 0);
  }
  const [row] = await dbAdmin
    .select({
      remaining: sql<string>`coalesce(sum(${budgetItems.estimatedAmount}) - sum(coalesce(${budgetItems.actualAmount}, 0)), 0)`,
    })
    .from(budgetItems)
    .where(and(eq(budgetItems.orgId, orgId), eq(budgetItems.year, scope.year), isNull(budgetItems.eventId)));
  return Number(row?.remaining ?? 0);
}
