import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles, shiftSignups, shifts, shiftTypes } from "@playa-os/db/schema";
import { and, eq, inArray, isNull } from "drizzle-orm";

import { getActiveYear } from "../queries/active-year";

export async function getMemberShiftView(orgId: string, profileId: string) {
  const active = await getActiveYear(orgId);
  const travel = active
    ? await dbAdmin.query.memberCampYears.findFirst({
        where: and(
          eq(memberCampYears.orgId, orgId),
          eq(memberCampYears.userId, profileId),
          eq(memberCampYears.year, active.year),
        ),
      })
    : undefined;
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
    arrivalDate: travel?.arrivalDate ?? null,
    departureDate: travel?.departureDate ?? null,
    shifts: rows.map((row) => ({
      ...row,
      coworkers: coworkers
        .filter((other) => other.shiftId === row.shiftId && other.userId !== profileId)
        .map((other) => other.name || "Unknown"),
    })),
  };
}
