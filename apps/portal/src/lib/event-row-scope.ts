import type { EventRowScope } from "@playa-os/portal-data/kitchen/scope";

import type { RenderableEventScope } from "@/lib/request-event-scope";

/** A rendered scope as the portal-data kitchen and shopping writers and predicates take it (ADR-132). */
export function eventRowScopeOf(scope: RenderableEventScope): EventRowScope {
  return { year: scope.year, eventId: scope.kind === "event" ? scope.event.id : null };
}
