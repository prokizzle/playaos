import { lockShiftRows, promoteShiftWaitlist } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles, shiftSignups, shifts, shiftTypes } from "@playa-os/db/schema";
import { and, asc, eq, gte, inArray, isNotNull, isNull } from "drizzle-orm";

import { getActiveYear } from "../queries/active-year";
import { ShiftAdminOperationError } from "./admin-operations";
import { cancelShiftSignup } from "./signup";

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
  if (!active) {
    return {
      shifts: [],
      profile: { arrivalDate: null, departureDate: null, status: profile.status },
    };
  }
  const travel = await dbAdmin.query.memberCampYears.findFirst({
    where: and(
      eq(memberCampYears.orgId, orgId),
      eq(memberCampYears.userId, profileId),
      eq(memberCampYears.year, active.year),
    ),
  });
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
    .where(
      and(
        eq(shifts.orgId, orgId),
        eq(shifts.isPublished, true),
        gte(shifts.shiftDate, date),
        eq(shifts.year, active.year),
      ),
    )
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
  if (operation.action === "cancel") {
    const result = await cancelShiftSignup({
      db: dbAdmin,
      orgId,
      userId: profileId,
      signupId: operation.signupId,
      allowPastCancellation: true,
      nullCapacity: 2,
    });
    if (!result.ok) {
      if (result.code === "signup_not_found" || result.code === "not_your_signup")
        throw new ShiftAdminOperationError("not_found", "Signup not found");
      throw new Error(result.error);
    }
    return { success: true as const };
  }
  const denial = await dbAdmin.transaction(async (tx) => {
    const profile = await tx.query.profiles.findFirst({
      where: and(eq(profiles.orgId, orgId), eq(profiles.id, profileId)),
    });
    if (!profile) throw new ShiftAdminOperationError("not_found", "Profile not found");
    if (profile.status !== "active")
      throw new ShiftAdminOperationError("validation", "Only active members can sign up for shifts");
    // Serialize capacity checks with all other API self-signups on the same shift.
    const [row] = await lockShiftRows(tx, orgId, [operation.shiftId]);
    if (!row?.is_published) throw new ShiftAdminOperationError("not_found", "Shift not found");
    await promoteShiftWaitlist(tx, orgId, row.id, { nullCapacity: 2 });
    const queued = await tx.query.shiftSignups.findFirst({
      columns: { userId: true },
      where: and(
        eq(shiftSignups.orgId, orgId),
        eq(shiftSignups.shiftId, row.id),
        isNull(shiftSignups.canceledAt),
        isNotNull(shiftSignups.waitlistedAt),
      ),
    });
    if (queued)
      return new ShiftAdminOperationError(
        "conflict",
        queued.userId === profileId ? "Already signed up for this shift" : "This shift has a waitlist",
      );
    const signups = await tx
      .select()
      .from(shiftSignups)
      .where(
        and(
          eq(shiftSignups.orgId, orgId),
          eq(shiftSignups.shiftId, row.id),
          isNull(shiftSignups.canceledAt),
          isNull(shiftSignups.waitlistedAt),
        ),
      );
    if (signups.length >= (row.max_slots ?? 2)) return new ShiftAdminOperationError("conflict", "Shift is full");
    const travel = await tx.query.memberCampYears.findFirst({
      where: and(
        eq(memberCampYears.orgId, orgId),
        eq(memberCampYears.userId, profileId),
        eq(memberCampYears.year, row.year),
      ),
    });
    if (
      travel?.arrivalDate &&
      travel.departureDate &&
      (row.shift_date < travel.arrivalDate || row.shift_date > travel.departureDate)
    )
      return new ShiftAdminOperationError("validation", "Shift is outside your attendance dates");
    if (signups.some((signup) => signup.userId === profileId))
      return new ShiftAdminOperationError("conflict", "Already signed up for this shift");
    const inserted = await tx
      .insert(shiftSignups)
      .values({ orgId, shiftId: row.id, userId: profileId, signedUpByUserId: profileId, status: "signed_up" })
      .onConflictDoUpdate({
        target: [shiftSignups.shiftId, shiftSignups.userId],
        set: {
          canceledAt: null,
          waitlistedAt: null,
          status: "signed_up",
          signedUpByUserId: profileId,
          forceAssigned: false,
        },
        setWhere: and(
          eq(shiftSignups.orgId, orgId),
          eq(shiftSignups.shiftId, row.id),
          eq(shiftSignups.userId, profileId),
          isNotNull(shiftSignups.canceledAt),
        ),
      })
      .returning({ id: shiftSignups.id });
    if (!inserted.length) return new ShiftAdminOperationError("conflict", "Already signed up for this shift");
  });
  if (denial) throw denial;
  return { success: true as const };
}
