import { shoppingItems } from "@playa-os/db/schema";
import { and, eq, isNull, type SQL } from "drizzle-orm";

import type { RenderableEventScope } from "@/lib/request-event-scope";

/**
 * The shopping rows a rendered scope owns (ADR-132): an event's rows, or on the annual path the
 * year's event-less rows. Event rows never leak into the annual list, nor another event's rows into
 * this one. Callers still add `eq(shoppingItems.orgId, orgId)`.
 */
export function shoppingScopeCondition(scope: RenderableEventScope): SQL {
  return scope.kind === "event"
    ? eq(shoppingItems.eventId, scope.event.id)
    : (and(isNull(shoppingItems.eventId), eq(shoppingItems.year, scope.year)) as SQL);
}
