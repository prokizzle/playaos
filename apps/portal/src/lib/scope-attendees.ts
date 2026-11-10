import { dbAdmin } from "@playa-os/db/client";
import { eventParticipations, memberCampYears } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

import { activeParticipationCondition } from "./active-event-participants";
import type { RenderableEventScope } from "./request-event-scope";

/** One member counted in a rendered scope, with the travel dates that scope records for them. */
export interface ScopeAttendee {
  profileId: string;
  arrivalDate: string | null;
  departureDate: string | null;
  /**
   * The event participation's restrictions on the event path. When answered (an empty list
   * included) they replace the profile's; null means unanswered and the profile's apply, as in
   * `20261106230000_event_dietary_profile_fallback.sql`. Always undefined on the annual path.
   */
  dietaryRestrictions?: string[] | null;
}

/**
 * The members a rendered scope covers (ADR-132), for admin exports and contact syncs.
 *
 * - `event`: that event's active participations: confirmed and not answered "not attending"
 *   (`activeParticipationCondition`). Another event in the same year never matches.
 * - `annual`: the year's `member_camp_years` rows, as before events existed.
 *
 * The scope comes from getRequestEventScope or resolveRenderedEventScope, never the server clock.
 * Reads through dbAdmin: callers must already hold an admin context for `orgId`.
 */
export async function listScopeAttendees(orgId: string, scope: RenderableEventScope): Promise<ScopeAttendee[]> {
  if (scope.kind === "event") {
    return dbAdmin
      .select({
        profileId: eventParticipations.profileId,
        arrivalDate: eventParticipations.arrivalDate,
        departureDate: eventParticipations.departureDate,
        dietaryRestrictions: eventParticipations.dietaryRestrictions,
      })
      .from(eventParticipations)
      .where(
        and(
          eq(eventParticipations.orgId, orgId),
          eq(eventParticipations.eventId, scope.event.id),
          activeParticipationCondition(),
        ),
      );
  }
  return dbAdmin
    .select({
      profileId: memberCampYears.userId,
      arrivalDate: memberCampYears.arrivalDate,
      departureDate: memberCampYears.departureDate,
    })
    .from(memberCampYears)
    .where(and(eq(memberCampYears.orgId, orgId), eq(memberCampYears.year, scope.year)));
}
