import { dbAdmin } from "@playa-os/db/client";
import { profiles, shiftSignups, shifts, shiftTypes } from "@playa-os/db/schema";
import { and, eq, inArray, isNull } from "drizzle-orm";

import { type ShiftScope, shiftScopeWhere } from "./scope";
import { getShiftScopeTravel } from "./scope-travel";

/**
 * A member's published assignments, coworkers and travel dates for one resolved scope
 * (ADR-132): an event's shifts, or a year's untagged shifts. The caller resolves the scope;
 * this never picks a year itself.
 */
export async function getMemberShiftView(orgId: string, profileId: string, scope: ShiftScope) {
  const travel = await getShiftScopeTravel(orgId, profileId, scope);
  const rows = await dbAdmin
    .select({
      signupId: shiftSignups.id,
      shiftId: shifts.id,
      shiftTypeName: shiftTypes.name,
      shiftDate: shifts.shiftDate,
      startTime: shifts.startTime,
      endTime: shifts.endTime,
      status: shiftSignups.status,
    })
    .from(shiftSignups)
    .innerJoin(shifts, and(eq(shifts.id, shiftSignups.shiftId), eq(shifts.orgId, orgId)))
    .innerJoin(shiftTypes, and(eq(shiftTypes.id, shifts.shiftTypeId), eq(shiftTypes.orgId, orgId)))
    // Cancelled and waitlisted signups keep their `status`; the state lives in these timestamps.
    .where(
      and(
        eq(shiftSignups.orgId, orgId),
        eq(shiftSignups.userId, profileId),
        eq(shifts.isPublished, true),
        shiftScopeWhere(scope),
        isNull(shiftSignups.canceledAt),
        isNull(shiftSignups.waitlistedAt),
      ),
    );
  const coworkers = rows.length
    ? await dbAdmin
        .select({ shiftId: shiftSignups.shiftId, userId: profiles.id, name: profiles.name })
        .from(shiftSignups)
        .innerJoin(profiles, and(eq(profiles.id, shiftSignups.userId), eq(profiles.orgId, orgId)))
        .where(
          and(
            eq(shiftSignups.orgId, orgId),
            isNull(shiftSignups.canceledAt),
            isNull(shiftSignups.waitlistedAt),
            inArray(
              shiftSignups.shiftId,
              rows.map((row) => row.shiftId),
            ),
          ),
        )
    : [];
  return {
    year: scope.year,
    eventId: scope.eventId || null,
    arrivalDate: travel.arrivalDate,
    departureDate: travel.departureDate,
    shifts: rows.map((row) => ({
      ...row,
      coworkers: coworkers
        .filter((other) => other.shiftId === row.shiftId && other.userId !== profileId)
        .map((other) => other.name || "Unknown"),
    })),
  };
}
