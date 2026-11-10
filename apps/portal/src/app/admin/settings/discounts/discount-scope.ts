import { discountCodeEvents, discountCodes } from "@playa-os/db/schema";
import { and, eq, type SQL, sql } from "drizzle-orm";

/** The scope a discounts page or action works in: an event, or an annual year. */
export type DiscountScope = { kind: "event"; eventId: string } | { kind: "annual"; year: number };

/**
 * The codes a scope manages (ADR-129, playa-0i3qp.11.11). An event owns the codes linked to it in
 * `discount_code_events`, the same link the payments flow checks before applying one, so event A
 * never lists or toggles event B's code even when both share a year. The annual path keeps its
 * year filter.
 */
export function discountScopeWhere(orgId: string, scope: DiscountScope): SQL {
  if (scope.kind === "annual") {
    return and(eq(discountCodes.orgId, orgId), eq(discountCodes.year, scope.year)) as SQL;
  }
  // Built with sql`` rather than a query builder, so the filter needs no database client.
  return and(
    eq(discountCodes.orgId, orgId),
    sql`exists (select 1 from ${discountCodeEvents} where ${and(
      eq(discountCodeEvents.orgId, orgId),
      eq(discountCodeEvents.eventId, scope.eventId),
      eq(discountCodeEvents.discountCodeId, discountCodes.id),
    )})`,
  ) as SQL;
}
