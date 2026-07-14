"use server";

import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles, shiftSignups, shifts } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { fromZonedTime } from "date-fns-tz";
import { and, count, eq, isNull, sql } from "drizzle-orm";

const SHIFT_TIMEZONE = "America/Los_Angeles";

// A shift date is eligible when it falls within the member's arrival/departure window (inclusive).
// Mirrors isEligibleForShiftDate in api/member/shifts/route.ts.
function isEligibleForShiftDate(shiftDate: string, arrivalDate: string | null, departureDate: string | null): boolean {
  if (!arrivalDate && !departureDate) return true;
  const date = new Date(shiftDate);
  if (arrivalDate && date < new Date(arrivalDate)) return false;
  if (departureDate && date > new Date(departureDate)) return false;
  return true;
}

/** Member self-signup for a published shift, honoring capacity, eligibility, and active status. */
export async function signUpForShift(shiftId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireOrgContext();

      const activeYear = await getActiveYear(orgId);
      if (!activeYear) throw new ValidationError("No active camp year");

      const [profile, campYear] = await Promise.all([
        dbAdmin.query.profiles.findFirst({
          columns: { id: true, status: true },
          where: and(eq(profiles.id, userId), eq(profiles.orgId, orgId)),
        }),
        dbAdmin.query.memberCampYears.findFirst({
          columns: { arrivalDate: true, departureDate: true },
          where: and(
            eq(memberCampYears.userId, userId),
            eq(memberCampYears.year, activeYear.year),
            eq(memberCampYears.orgId, orgId),
          ),
        }),
      ]);

      if (!profile) throw new NotFoundError("Profile");
      if (profile.status !== "active") throw new ValidationError("Only active members can sign up for shifts");

      const shift = await dbAdmin.query.shifts.findFirst({
        columns: { id: true, shiftDate: true, maxSlots: true, isPublished: true },
        where: and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId), eq(shifts.year, activeYear.year)),
      });
      if (!shift?.isPublished) throw new NotFoundError("Shift");

      // Members can only sign up for shifts today or later (matches the available-shifts UI filter).
      const today = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Los_Angeles" });
      if (shift.shiftDate < today) throw new ValidationError("This shift has already started");

      const existing = await dbAdmin.query.shiftSignups.findFirst({
        columns: { id: true },
        where: and(eq(shiftSignups.shiftId, shiftId), eq(shiftSignups.userId, userId), eq(shiftSignups.orgId, orgId)),
      });
      if (existing) throw new ConflictError("You're already signed up for this shift");

      if (!isEligibleForShiftDate(shift.shiftDate, campYear?.arrivalDate ?? null, campYear?.departureDate ?? null)) {
        throw new ValidationError("This shift is outside your attendance dates");
      }

      await dbAdmin.transaction(async (tx) => {
        // Serialize capacity checks for this shift so concurrent requests cannot both claim the last slot.
        const [lockedShift] = await tx.execute<{
          max_slots: number | null;
          is_published: boolean;
          shift_date: string;
          start_time: string | null;
          year: number;
        }>(
          sql`select ${shifts.maxSlots}, ${shifts.isPublished}, ${shifts.shiftDate}, ${shifts.startTime}, ${shifts.year} from ${shifts} where ${shifts.id} = ${shiftId} and ${shifts.orgId} = ${orgId} for update`,
        );

        if (!lockedShift?.is_published || lockedShift.year !== activeYear.year) throw new NotFoundError("Shift");
        const lockedNow = new Date();
        const lockedToday = lockedNow.toLocaleDateString("sv-SE", { timeZone: SHIFT_TIMEZONE });
        if (lockedShift.shift_date < lockedToday) throw new ValidationError("This shift has already started");
        if (lockedShift.start_time) {
          const shiftStart = fromZonedTime(`${lockedShift.shift_date}T${lockedShift.start_time}`, SHIFT_TIMEZONE);
          if (lockedNow >= shiftStart) throw new ValidationError("This shift has already started");
        }
        if (
          !isEligibleForShiftDate(
            lockedShift.shift_date,
            campYear?.arrivalDate ?? null,
            campYear?.departureDate ?? null,
          )
        ) {
          throw new ValidationError("This shift is outside your attendance dates");
        }
        const maxSlots = lockedShift?.max_slots ?? null;
        const lockedExisting = await tx.query.shiftSignups.findFirst({
          columns: { id: true },
          where: and(eq(shiftSignups.shiftId, shiftId), eq(shiftSignups.userId, userId), eq(shiftSignups.orgId, orgId)),
        });
        if (lockedExisting) throw new ConflictError("You're already signed up for this shift");

        if (maxSlots != null) {
          const [countRow] = await tx
            .select({ cnt: count() })
            .from(shiftSignups)
            .where(
              and(
                eq(shiftSignups.shiftId, shiftId),
                eq(shiftSignups.orgId, orgId),
                isNull(shiftSignups.canceledAt),
                isNull(shiftSignups.waitlistedAt),
              ),
            );
          if (Number(countRow?.cnt ?? 0) >= maxSlots) throw new ConflictError("This shift is full");
        }

        await tx.insert(shiftSignups).values({
          shiftId,
          userId,
          signedUpByUserId: userId,
          status: "signed_up",
          orgId,
        });
      });

      invalidate.memberShifts();
    },
    { action: "signUpForShift" },
  );
}

/** Cancel the member's own signup (scoped to the caller — cannot cancel another member's signup). */
export async function cancelShiftSignup(signupId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireOrgContext();

      const signup = await dbAdmin.query.shiftSignups.findFirst({
        columns: { id: true, userId: true },
        where: and(eq(shiftSignups.id, signupId), eq(shiftSignups.orgId, orgId)),
      });
      if (!signup || signup.userId !== userId) throw new NotFoundError("Signup");

      await dbAdmin.delete(shiftSignups).where(and(eq(shiftSignups.id, signupId), eq(shiftSignups.orgId, orgId)));

      invalidate.memberShifts();
    },
    { action: "cancelShiftSignup" },
  );
}
