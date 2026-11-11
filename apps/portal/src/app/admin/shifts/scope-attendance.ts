import "server-only";

import { dbAdmin } from "@playa-os/db/client";
import { eventParticipations, memberCampYears } from "@playa-os/db/schema";
import { buildCampYearMap } from "@playa-os/portal-data/queries/camp-years";
import type { ShiftScope } from "@playa-os/portal-data/shifts/scope";
import { and, eq, inArray } from "drizzle-orm";

import { activeParticipationCondition } from "@/lib/active-event-participants";

export type AttendanceDates = ReturnType<typeof buildCampYearMap>;

/**
 * On-playa dates for the members a shift scope can staff (ADR-132), keyed by profile id. Event
 * scope: the event's active participants (confirmed, not declined) with their event travel dates;
 * anyone else is absent from the map. Annual scope: `memberIds` with the year's camp dates.
 *
 * The event branch reads every active participant of the one event rather than an IN list of
 * `memberIds`: the set is bounded by the event's size, and callers only look members up in it.
 * Callers must already hold the shift planner gate for `orgId`: this reads through dbAdmin.
 */
export async function scopeAttendance(orgId: string, scope: ShiftScope, memberIds: string[]): Promise<AttendanceDates> {
  if (memberIds.length === 0) return new Map();
  if (!scope.eventId) return buildCampYearMap(await annualAttendance(orgId, scope.year, memberIds));
  const rows = await dbAdmin
    .select({
      userId: eventParticipations.profileId,
      arrivalDate: eventParticipations.arrivalDate,
      departureDate: eventParticipations.departureDate,
    })
    .from(eventParticipations)
    .where(
      and(
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.eventId, scope.eventId),
        activeParticipationCondition(),
      ),
    );
  return buildCampYearMap(rows);
}

/** A year with no event: the members' annual travel dates for that year (playa-0i3qp.11.5.9). */
function annualAttendance(orgId: string, year: number, memberIds: string[]) {
  return dbAdmin
    .select({
      userId: memberCampYears.userId,
      arrivalDate: memberCampYears.arrivalDate,
      departureDate: memberCampYears.departureDate,
    })
    .from(memberCampYears)
    .where(
      and(eq(memberCampYears.orgId, orgId), eq(memberCampYears.year, year), inArray(memberCampYears.userId, memberIds)),
    );
}
