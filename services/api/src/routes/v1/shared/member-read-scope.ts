import type { ResolvedReadScope } from "@playa-os/portal-data/org/resolved-read-scope";

import { resolveYearedEventScope } from "../../../lib/event-scope";

/**
 * The resolved scope a member self-read is for (ADR-132): an explicit `eventId`, an unambiguous
 * `year`, else the configured active camp year, never the clock. Throws the shared scope errors:
 * 404 unknown event, 400 year/event mismatch or no camp year configured, 409 EVENT_REQUIRED.
 */
export async function memberReadScope(
  orgId: string,
  params: { year?: number; eventId?: string },
): Promise<ResolvedReadScope> {
  const scope = await resolveYearedEventScope(orgId, params);
  return scope.kind === "event"
    ? { kind: "event", eventId: scope.event.id, year: scope.year }
    : { kind: "annual", year: scope.year };
}

/** The `eventId` a self-read answered for, or null on the annual path. */
export function scopeEventId(scope: ResolvedReadScope): string | null {
  return scope.kind === "event" ? scope.eventId : null;
}
