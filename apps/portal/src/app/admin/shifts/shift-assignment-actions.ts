"use server";

import { lockShiftForSignup, participatesInShiftEvent, removeShiftSignupAsAdmin } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, profiles, shelterAssignments, shiftSignups, shifts, shiftTypes } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { pushNoop, sendPush } from "@playa-os/portal-data/notifications/push";
import { buildCampYearMap, getCampYearsForUsers } from "@playa-os/portal-data/queries/camp-years";
import type { ShiftRole } from "@playa-os/portal-data/shifts/assignment-role";
import { logShiftOverAssign } from "@playa-os/portal-data/shifts/over-assign";
import { findUnavailableProfileIds, validateShiftAssignment } from "@playa-os/portal-data/shifts/utils";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { format, parseISO } from "date-fns";
import { and, eq, inArray } from "drizzle-orm";

export type { ShiftRole } from "@playa-os/portal-data/shifts/assignment-role";

/** Refusal for an admin assignment of a non-participant to an event-tagged shift (playa-0i3qp.5). */
const NOT_EVENT_PARTICIPANT = "Member is not a confirmed participant of this shift's event";

/** Fire-and-forget: notify a member they were assigned to a shift (push only). Email is handled by third-party. */
async function notifyMemberOfShiftAssignment(shiftId: string, userId: string, orgId: string) {
  const shift = await dbAdmin
    .select({
      shiftDate: shifts.shiftDate,
      startTime: shifts.startTime,
      shiftTypeName: shiftTypes.name,
    })
    .from(shifts)
    .leftJoin(shiftTypes, and(eq(shiftTypes.id, shifts.shiftTypeId), eq(shiftTypes.orgId, orgId)))
    .where(and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId)))
    .limit(1)
    .then((rows) => rows[0]);

  if (!shift) return;

  const shiftTypeName = shift.shiftTypeName ?? "Shift";
  const shiftDateFormatted = format(parseISO(shift.shiftDate), "EEEE, MMMM d");
  const startTime = shift.startTime?.slice(0, 5) ?? "09:00";

  sendPush({
    userIds: [userId],
    orgId,
    title: "Shift assignment",
    body: `${shiftTypeName} on ${shiftDateFormatted} at ${startTime}`,
    category: "shift_assignment_notification",
    data: { shiftId },
  }).catch(pushNoop);
}

export async function assignUserToShift(shiftId: string, userId: string, options?: { forceAssign?: boolean }) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId } = await requireAdminContext();

      // Always verify the shift belongs to this org, regardless of forceAssign
      const shift = await dbAdmin.query.shifts.findFirst({
        where: and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId)),
        columns: { shiftDate: true },
      });
      if (!shift) throw new NotFoundError("Shift");

      if (!options?.forceAssign) {
        const shiftYear = Number(shift.shiftDate.slice(0, 4));
        const campYear = await dbAdmin.query.memberCampYears.findFirst({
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

      const existing = await dbAdmin.query.shiftSignups.findFirst({
        where: and(eq(shiftSignups.shiftId, shiftId), eq(shiftSignups.userId, userId), eq(shiftSignups.orgId, orgId)),
        columns: { id: true },
      });
      if (existing) {
        throw new ConflictError("Member is already assigned to this shift");
      }

      try {
        await dbAdmin.transaction(async (tx) => {
          // Global lock order: participation FOR SHARE, then the shift (see lockShiftForSignup).
          const locked = await lockShiftForSignup(tx, orgId, shiftId, [userId], {
            actorProfileIds: [profileId],
          });
          if (!locked) throw new NotFoundError("Shift");
          if (locked.shift.event_id && !participatesInShiftEvent(locked.participations.get(userId)))
            throw new ValidationError(NOT_EVENT_PARTICIPANT);
          const target = await tx.query.profiles.findFirst({
            where: and(eq(profiles.id, userId), eq(profiles.orgId, orgId)),
            columns: { id: true },
          });
          if (!target) throw new NotFoundError("Member");
          await tx.insert(shiftSignups).values({
            shiftId,
            userId,
            signedUpByUserId: profileId,
            status: "confirmed",
            forceAssigned: options?.forceAssign ?? false,
            orgId,
          });
          await logShiftOverAssign(tx, {
            orgId,
            shiftId,
            maxSlots: locked.shift.max_slots,
            actorProfileId: profileId,
          });
        });
      } catch (err: unknown) {
        if (typeof err === "object" && err !== null && "code" in err && err.code === "23505") {
          throw new ConflictError("Member is already assigned to this shift");
        }
        throw err;
      }

      void notifyMemberOfShiftAssignment(shiftId, userId, orgId).catch(pushNoop);

      invalidate.adminShifts();
      track(profileId, EVENTS.SHIFT_ASSIGNMENT_CREATED, { shiftId, userId });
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
export async function assignShelterToShift(shiftId: string, shelterId: string, options?: { forceAssign?: boolean }) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId } = await requireAdminContext();

      const assignments = await dbAdmin
        .select({
          userId: shelterAssignments.userId,
          profileId: profiles.id,
          profileStatus: profiles.status,
        })
        .from(shelterAssignments)
        .innerJoin(profiles, and(eq(profiles.id, shelterAssignments.userId), eq(profiles.orgId, orgId)))
        .where(and(eq(shelterAssignments.shelterId, shelterId), eq(shelterAssignments.orgId, orgId)));

      const activeOccupants = assignments.filter((a) => a.profileStatus === "active");

      if (activeOccupants.length === 0) {
        throw new ConflictError("No active members in this shelter");
      }

      const shift = await dbAdmin.query.shifts.findFirst({
        where: and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId)),
        columns: { shiftDate: true },
      });

      if (!shift) throw new NotFoundError("Shift");

      const shiftYear = Number(shift.shiftDate.slice(0, 4));
      const occupantUserIds = activeOccupants.map((a) => a.userId);
      const campYearMap = buildCampYearMap(await getCampYearsForUsers(occupantUserIds, shiftYear, orgId));

      // Validate all occupants if not force-assigning
      if (!options?.forceAssign) {
        const unavailableProfileIds = findUnavailableProfileIds(activeOccupants, campYearMap, shift.shiftDate);
        if (unavailableProfileIds.length > 0) {
          return {
            conflictType: "shelter_availability" as const,
            unavailableCount: unavailableProfileIds.length,
            totalCount: activeOccupants.length,
          };
        }
      }

      // Single query to find which occupants are already assigned to this shift
      const alreadyAssigned = await dbAdmin
        .select({ userId: shiftSignups.userId })
        .from(shiftSignups)
        .where(
          and(
            eq(shiftSignups.shiftId, shiftId),
            eq(shiftSignups.orgId, orgId),
            inArray(shiftSignups.userId, occupantUserIds),
          ),
        );

      const assignedUserIds = new Set(alreadyAssigned.map((s) => s.userId));
      const newOccupants = activeOccupants.filter((a) => !assignedUserIds.has(a.userId));
      let assignedCount = 0;
      let skippedCount = activeOccupants.length;

      if (newOccupants.length > 0) {
        const inserted = await dbAdmin.transaction(async (tx) => {
          const occupantIds = newOccupants.map((a) => a.userId);
          // Global lock order: participation FOR SHARE, then the shift (see lockShiftForSignup).
          const locked = await lockShiftForSignup(tx, orgId, shiftId, occupantIds, {
            actorProfileIds: [profileId],
          });
          if (!locked) throw new NotFoundError("Shift");
          const nonParticipants = locked.shift.event_id
            ? occupantIds.filter((id) => !participatesInShiftEvent(locked.participations.get(id)))
            : [];
          if (nonParticipants.length)
            throw new ValidationError(
              `${nonParticipants.length} of ${occupantIds.length} shelter members are not confirmed participants of this shift's event`,
            );
          const rows = await tx
            .insert(shiftSignups)
            .values(
              newOccupants.map((a) => ({
                shiftId,
                userId: a.userId,
                signedUpByUserId: profileId,
                status: "confirmed" as const,
                forceAssigned: options?.forceAssign ?? false,
                orgId,
              })),
            )
            .onConflictDoNothing({ target: [shiftSignups.shiftId, shiftSignups.userId] })
            .returning({ userId: shiftSignups.userId });
          if (rows.length)
            await logShiftOverAssign(tx, {
              orgId,
              shiftId,
              maxSlots: locked.shift.max_slots,
              actorProfileId: profileId,
            });
          return rows;
        });

        assignedCount = inserted.length;
        skippedCount = activeOccupants.length - assignedCount;

        const insertedUserIds = new Set(inserted.map((r) => r.userId));
        for (const a of newOccupants) {
          if (!insertedUserIds.has(a.userId)) continue;
          void notifyMemberOfShiftAssignment(shiftId, a.userId, orgId).catch(pushNoop);
        }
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
      const { orgId } = await requireAdminContext();

      await removeShiftSignupAsAdmin(signupId, orgId);

      invalidate.adminShifts();
    },
    { action: "removeShiftSignup" },
  );
}

export async function updateSignupRole(signupId: string, role: ShiftRole) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      await dbAdmin
        .update(shiftSignups)
        .set({ role })
        .where(and(eq(shiftSignups.id, signupId), eq(shiftSignups.orgId, orgId)));

      invalidate.adminShifts();
    },
    { action: "updateSignupRole" },
  );
}
