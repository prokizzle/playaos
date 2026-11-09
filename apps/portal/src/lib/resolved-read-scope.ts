import type { ResolvedReadScope } from "@playa-os/portal-data/org/resolved-read-scope";

import type { RenderableEventScope } from "./request-event-scope";

/**
 * The portal-data read scope for a scope a page rendered (ADR-132, playa-0i3qp.11.4.8). Kept apart
 * from request-event-scope so a section can map its scope without loading the resolver.
 */
export function toResolvedReadScope(scope: RenderableEventScope): ResolvedReadScope {
  return scope.kind === "event"
    ? { kind: "event", eventId: scope.event.id, year: scope.year }
    : { kind: "annual", year: scope.year };
}
