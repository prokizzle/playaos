import "server-only";

import { dbAdmin } from "@playa-os/db/client";
import { eventParticipations } from "@playa-os/db/schema";
import { buildCampYearMap, getCampYearsForUsers } from "@playa-os/portal-data/queries/camp-years";
import type { ShiftScope } from "@playa-os/portal-data/shifts/scope";
import { and, eq } from "drizzle-orm";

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
  if (!scope.eventId) return buildCampYearMap(await getCampYearsForUsers(memberIds, scope.year, orgId));
  if (memberIds.length === 0) return new Map();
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
