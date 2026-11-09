import { shoppingItems } from "@playa-os/db/schema";
import { eventRowScope } from "@playa-os/portal-data/kitchen/scope";
import type { SQL } from "drizzle-orm";

import { eventRowScopeOf } from "@/lib/event-row-scope";
import type { RenderableEventScope } from "@/lib/request-event-scope";

/**
 * The shopping rows a rendered scope owns (ADR-132): an event's rows, or on the annual path the
 * year's event-less rows. Event rows never leak into the annual list, nor another event's rows into
 * this one. Callers still add `eq(shoppingItems.orgId, orgId)`.
 */
export function shoppingScopeCondition(scope: RenderableEventScope): SQL {
  return eventRowScope(shoppingItems, eventRowScopeOf(scope));
}
