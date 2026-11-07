import type { ParticipationScope } from "@playa-os/portal-data/participation/write";
import { SHIFT_TIMEZONE } from "@playa-os/portal-data/shifts/signup-guards";

import type { RenderableEventScope } from "@/lib/request-event-scope";

/** The portal-data scope for a rendered member scope (ADR-132): the event, or the legacy year. */
export function groupParticipationScope(scope: RenderableEventScope): ParticipationScope {
  return scope.kind === "event" ? { eventId: scope.event.id } : { year: scope.year };
}

/**
 * The time zone that decides "today" for the scope's shifts: the event's own, else the camp
 * default. A published event always has one (DB check), so the fallback only covers the annual
 * path, which has no event.
 */
export function groupShiftTimeZone(scope: RenderableEventScope): string {
  return scope.kind === "event" ? (scope.event.timezone ?? SHIFT_TIMEZONE) : SHIFT_TIMEZONE;
}
