import { feeTiers } from "@playa-os/db/schema";
import { and, eq, isNull, type SQL } from "drizzle-orm";

import type { RenderableEventScope } from "@/lib/request-event-scope";

/**
 * Which fee tiers a rendered scope owns (ADR-129). Fee tiers have no reusable form: the event path
 * reads that event's tiers only, the annual path that year's tiers with no event.
 */
export function feeTierScope(scope: RenderableEventScope): SQL | undefined {
  return scope.kind === "event"
    ? eq(feeTiers.eventId, scope.event.id)
    : and(eq(feeTiers.year, scope.year), isNull(feeTiers.eventId));
}

/**
 * The scope columns of a rendered scope: the event and its year, or the annual year with no event.
 * New fee tiers get these values, and they are the `definitionScope` arguments for commitments and
 * add-ons. Never the server clock.
 */
export function scopeColumns(scope: RenderableEventScope): { eventId: string | null; year: number } {
  return { eventId: scope.kind === "event" ? scope.event.id : null, year: scope.year };
}
