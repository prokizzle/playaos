"use server";

import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles, shiftSignups, shifts } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, count, eq, isNull } from "drizzle-orm";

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

      // A null maxSlots means unlimited capacity (see packages/db/src/queries/shifts.ts) — only
      // enforce a cap when maxSlots is set. v1 capacity is a read-then-insert (matches the existing
      // api/member/shifts POST); two concurrent signups could briefly over-fill a shift — atomic
      // enforcement (locked count + insert) is tracked in PLA-951.
      if (shift.maxSlots != null) {
        const [countRow] = await dbAdmin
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
        if (Number(countRow?.cnt ?? 0) >= shift.maxSlots) throw new ConflictError("This shift is full");
      }

      await dbAdmin.insert(shiftSignups).values({
        shiftId,
        userId,
        signedUpByUserId: userId,
        status: "signed_up",
        orgId,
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
