"use server";

import { format, parseISO } from "date-fns";
import { and, eq, inArray } from "drizzle-orm";

import { EVENTS, track } from "@/lib/analytics";
import { requireOrgContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { memberCampYears, profiles, shelterAssignments, shiftSignups, shifts } from "@/lib/drizzle/schema/schema";
import { ConflictError, NotFoundError } from "@/lib/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { pushNoop, sendPush } from "@/lib/notifications/push";

import { validateShiftAssignment } from "./utils";

// Service roles + camp infrastructure roles
export type ShiftRole =
  | "lead"
  | "grill_master"
  | "batter_maker"
  | "fluffer"
  | "volunteer"
  | "water"
  | "pump_trucks"
  | "placement"
  | "power_hookup"
  | "burn_barrel"
  | "compost_recycling";

/** Fire-and-forget: notify a member they were assigned to a shift (push only). Email is handled by third-party. */
async function notifyMemberOfShiftAssignment(shiftId: string, userId: string, orgId: string) {
  const shift = await db.query.shifts.findFirst({
    where: and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId)),
    columns: { shiftDate: true, startTime: true, endTime: true },
    with: { shiftType: { columns: { name: true } } },
  });

  if (!shift) return;

  const shiftTypeName = (shift as unknown as { shiftType: { name: string } | null }).shiftType?.name ?? "Shift";
  const shiftDateFormatted = format(parseISO(shift.shiftDate), "EEEE, MMMM d");
  const startTime = shift.startTime?.slice(0, 5) ?? "09:00";

  sendPush({
    userIds: [userId],
    title: "Shift assignment",
    body: `${shiftTypeName} on ${shiftDateFormatted} at ${startTime}`,
    category: "shift_assignment_notification",
    data: { shiftId },
  }).catch(pushNoop);
}

export async function assignUserToShift(
  shiftId: string,
  userId: string,
  adminUserId: string,
  options?: { forceAssign?: boolean },
) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();

      // Always verify the shift belongs to this org, regardless of forceAssign
      const shift = await db.query.shifts.findFirst({
        where: and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId)),
        columns: { shiftDate: true },
      });
      if (!shift) throw new NotFoundError("Shift");

      if (!options?.forceAssign) {
        const shiftYear = Number(shift.shiftDate.slice(0, 4));
        const campYear = await db.query.memberCampYears.findFirst({
          where: and(
            eq(memberCampYears.userId, userId),
            eq(memberCampYears.year, shiftYear),
            eq(memberCampYears.orgId, orgId),
          ),
          columns: { arrivalDate: true, departureDate: true },
        });

        if (campYear) {
          const validation = validateShiftAssignment(shift.shiftDate, {
            arrival_date: campYear.arrivalDate,
            departure_date: campYear.departureDate,
          });

          if (!validation.valid) {
            return {
              conflictType: "availability" as const,
              error: validation.error ?? "Member unavailable for this shift date",
            };
          }
        }
      }

      await db.insert(shiftSignups).values({
        shiftId,
        userId,
        signedUpByUserId: adminUserId,
        status: "confirmed",
        forceAssigned: options?.forceAssign ?? false,
        orgId,
      });

      void notifyMemberOfShiftAssignment(shiftId, userId, orgId).catch(pushNoop);

      invalidate.adminShifts();
      track(adminUserId, EVENTS.SHIFT_ASSIGNMENT_CREATED, { shiftId, userId });
    },
    { action: "assignUserToShift" },
  );
}

// Alias for backward compatibility
export const assignMemberToShift = assignUserToShift;

/**
 * Assigns all occupants of a shelter to a shift.
 * Validates group availability unless forceAssign is true.
 */
export async function assignShelterToShift(
  shiftId: string,
  shelterId: string,
  adminUserId: string,
  options?: { forceAssign?: boolean },
) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();

      const assignments = await db
        .select({
          userId: shelterAssignments.userId,
          profileId: profiles.id,
          profileStatus: profiles.status,
        })
        .from(shelterAssignments)
        .innerJoin(profiles, eq(profiles.id, shelterAssignments.userId))
        .where(and(eq(shelterAssignments.shelterId, shelterId), eq(shelterAssignments.orgId, orgId)));

      const activeOccupants = assignments.filter((a) => a.profileStatus === "active");

      if (activeOccupants.length === 0) {
        throw new ConflictError("No active members in this shelter");
      }

      const shift = await db.query.shifts.findFirst({
        where: and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId)),
        columns: { shiftDate: true },
      });

      if (!shift) throw new NotFoundError("Shift");

      const shiftYear = Number(shift.shiftDate.slice(0, 4));
      const occupantUserIds = activeOccupants.map((a) => a.userId);
      const campYears = await db
        .select({
          userId: memberCampYears.userId,
          arrivalDate: memberCampYears.arrivalDate,
          departureDate: memberCampYears.departureDate,
        })
        .from(memberCampYears)
        .where(
          and(
            eq(memberCampYears.year, shiftYear),
            eq(memberCampYears.orgId, orgId),
            inArray(memberCampYears.userId, occupantUserIds),
          ),
        );

      const campYearMap = new Map(
        campYears.map((cy) => [cy.userId, { arrival_date: cy.arrivalDate, departure_date: cy.departureDate }]),
      );

      // Validate all occupants if not force-assigning
      if (!options?.forceAssign) {
        const unavailable: string[] = [];
        for (const a of activeOccupants) {
          const dates = campYearMap.get(a.userId);
          const validation = validateShiftAssignment(shift.shiftDate, {
            arrival_date: dates?.arrival_date ?? null,
            departure_date: dates?.departure_date ?? null,
          });
          if (!validation.valid) {
            unavailable.push(a.profileId);
          }
        }
        if (unavailable.length > 0) {
          return {
            conflictType: "shelter_availability" as const,
            unavailableCount: unavailable.length,
            totalCount: activeOccupants.length,
          };
        }
      }

      // Assign each occupant (skip if already assigned)
      let assignedCount = 0;
      let skippedCount = 0;

      for (const a of activeOccupants) {
        const userId = a.userId;

        // Check if already assigned to this shift
        const existing = await db.query.shiftSignups.findFirst({
          where: and(eq(shiftSignups.shiftId, shiftId), eq(shiftSignups.userId, userId), eq(shiftSignups.orgId, orgId)),
          columns: { id: true },
        });

        if (existing) {
          skippedCount++;
          continue;
        }

        await db.insert(shiftSignups).values({
          shiftId,
          userId,
          signedUpByUserId: adminUserId,
          status: "confirmed",
          forceAssigned: options?.forceAssign ?? false,
          orgId,
        });

        assignedCount++;
        void notifyMemberOfShiftAssignment(shiftId, userId, orgId).catch(pushNoop);
      }

      invalidate.adminShifts();
      return { assignedCount, skippedCount };
    },
    { action: "assignShelterToShift" },
  );
}

export async function removeShiftSignup(signupId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();

      await db.delete(shiftSignups).where(and(eq(shiftSignups.id, signupId), eq(shiftSignups.orgId, orgId)));

      invalidate.adminShifts();
    },
    { action: "removeShiftSignup" },
  );
}

export async function updateSignupRole(signupId: string, role: ShiftRole) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();

      await db
        .update(shiftSignups)
        .set({ role })
        .where(and(eq(shiftSignups.id, signupId), eq(shiftSignups.orgId, orgId)));

      invalidate.adminShifts();
    },
    { action: "updateSignupRole" },
  );
}
