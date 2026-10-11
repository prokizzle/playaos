import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles, shiftSignups, shifts, shiftTypes } from "@playa-os/db/schema";
import { and, asc, eq, gte, inArray, isNull, sql } from "drizzle-orm";

import { getActiveYear } from "../queries/active-year";
import { ShiftAdminOperationError } from "./admin-operations";

export async function getMobileShifts(
  orgId: string,
  profileId: string,
  type: "available" | "my-shifts",
  date: string,
  year?: number,
) {
  const active = year === undefined ? await getActiveYear(orgId) : { year };
  const profile = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.orgId, orgId), eq(profiles.id, profileId)),
  });
  if (!profile) throw new ShiftAdminOperationError("not_found", "Profile not found");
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
      id: shifts.id,
      date: shifts.shiftDate,
      startTime: shifts.startTime,
      endTime: shifts.endTime,
      maxSlots: shifts.maxSlots,
      type: { id: shiftTypes.id, name: shiftTypes.name, description: shiftTypes.description },
    })
    .from(shifts)
    .innerJoin(shiftTypes, and(eq(shiftTypes.id, shifts.shiftTypeId), eq(shiftTypes.orgId, orgId)))
    .where(and(eq(shifts.orgId, orgId), gte(shifts.shiftDate, date), ...(active ? [eq(shifts.year, active.year)] : [])))
    .orderBy(asc(shifts.shiftDate), asc(shifts.startTime));
  const signups = rows.length
    ? await dbAdmin
        .select()
        .from(shiftSignups)
        .where(
          and(
            eq(shiftSignups.orgId, orgId),
            isNull(shiftSignups.canceledAt),
            isNull(shiftSignups.waitlistedAt),
            inArray(
              shiftSignups.shiftId,
              rows.map((row) => row.id),
            ),
          ),
        )
    : [];
  return {
    shifts: rows.flatMap((row) => {
      const mine = signups.find((signup) => signup.shiftId === row.id && signup.userId === profileId);
      if (type === "my-shifts" && !mine) return [];
      const currentSignups = signups.filter((signup) => signup.shiftId === row.id).length;
      const maxSlots = row.maxSlots ?? 2;
      return [
        {
          ...row,
          maxSlots,
          currentSignups,
          isFull: currentSignups >= maxSlots,
          isSignedUp: !!mine,
          isEligible:
            profile.status === "active" &&
            (!travel?.arrivalDate ||
              !travel.departureDate ||
              (row.date >= travel.arrivalDate && row.date <= travel.departureDate)),
          ...(mine ? { signupId: mine.id, signupStatus: mine.status } : {}),
        },
      ];
    }),
    profile: {
      arrivalDate: travel?.arrivalDate ?? null,
      departureDate: travel?.departureDate ?? null,
      status: profile.status,
    },
  };
}
export async function runMemberShiftAction(
  orgId: string,
  profileId: string,
  operation: { action: "signup"; shiftId: string } | { action: "cancel"; signupId: string },
) {
  await dbAdmin.transaction(async (tx) => {
    if (operation.action === "cancel") {
      const row = await tx.query.shiftSignups.findFirst({
        where: and(
          eq(shiftSignups.orgId, orgId),
          eq(shiftSignups.id, operation.signupId),
          eq(shiftSignups.userId, profileId),
        ),
      });
      if (!row) throw new ShiftAdminOperationError("not_found", "Signup not found");
      await tx
        .delete(shiftSignups)
        .where(and(eq(shiftSignups.orgId, orgId), eq(shiftSignups.id, row.id), eq(shiftSignups.userId, profileId)));
      return;
    }
    const profile = await tx.query.profiles.findFirst({
      where: and(eq(profiles.orgId, orgId), eq(profiles.id, profileId)),
    });
    if (!profile) throw new ShiftAdminOperationError("not_found", "Profile not found");
    if (profile.status !== "active")
      throw new ShiftAdminOperationError("validation", "Only active members can sign up for shifts");
    // Serialize capacity checks with all other API self-signups on the same shift.
    const [row] = await tx.execute<{ id: string; shift_date: string; max_slots: number | null }>(
      sql`select ${shifts.id}, ${shifts.shiftDate}, ${shifts.maxSlots} from ${shifts} where ${shifts.orgId}=${orgId} and ${shifts.id}=${operation.shiftId} for update`,
    );
    if (!row) throw new ShiftAdminOperationError("not_found", "Shift not found");
    const signups = await tx
      .select()
      .from(shiftSignups)
      .where(and(eq(shiftSignups.orgId, orgId), eq(shiftSignups.shiftId, row.id)));
    if (signups.length >= (row.max_slots ?? 2)) throw new ShiftAdminOperationError("conflict", "Shift is full");
    const travel = await tx.query.memberCampYears.findFirst({
      where: and(
        eq(memberCampYears.orgId, orgId),
        eq(memberCampYears.userId, profileId),
        eq(memberCampYears.year, Number(row.shift_date.slice(0, 4))),
      ),
    });
    if (
      travel?.arrivalDate &&
      travel.departureDate &&
      (row.shift_date < travel.arrivalDate || row.shift_date > travel.departureDate)
    )
      throw new ShiftAdminOperationError("validation", "Shift is outside your attendance dates");
    if (signups.some((signup) => signup.userId === profileId))
      throw new ShiftAdminOperationError("conflict", "Already signed up for this shift");
    const inserted = await tx
      .insert(shiftSignups)
      .values({ orgId, shiftId: row.id, userId: profileId, signedUpByUserId: profileId, status: "signed_up" })
      .onConflictDoNothing({ target: [shiftSignups.shiftId, shiftSignups.userId] })
      .returning({ id: shiftSignups.id });
    if (!inserted.length) throw new ShiftAdminOperationError("conflict", "Already signed up for this shift");
  });
  return { success: true as const };
}
