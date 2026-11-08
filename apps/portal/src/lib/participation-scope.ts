import type { ParticipationScope } from "@playa-os/portal-data/participation/write";

import type { RenderableEventScope } from "./request-event-scope";

/** The portal-data scope for a rendered member scope (ADR-132): the event, or the legacy year. */
export function participationScopeOf(scope: RenderableEventScope): ParticipationScope {
  return scope.kind === "event" ? { eventId: scope.event.id } : { year: scope.year };
}
