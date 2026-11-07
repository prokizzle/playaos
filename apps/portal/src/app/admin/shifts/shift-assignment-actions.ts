"use server";

import type { Tx } from "@playa-os/db";
import { lockShiftForSignup, lockShiftRows, participatesInShiftEvent, removeShiftSignupAsAdmin } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { profiles, shelterAssignments, shelters, shiftSignups, shifts, shiftTypes } from "@playa-os/db/schema";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { pushNoop, sendPush } from "@playa-os/portal-data/notifications/push";
import type { ShiftRole } from "@playa-os/portal-data/shifts/assignment-role";
import { logShiftOverAssign } from "@playa-os/portal-data/shifts/over-assign";
import { getShiftScopeTravel } from "@playa-os/portal-data/shifts/scope-travel";
import { findUnavailableProfileIds, validateShiftAssignment } from "@playa-os/portal-data/shifts/utils";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { format, parseISO } from "date-fns";
import { and, eq, inArray } from "drizzle-orm";

import { scopeAttendance } from "./scope-attendance";
import { shelterAssignmentScopeWhere, shelterScopeWhere } from "./shelter-scope-where";
import { assertShiftRowInScope, requireShiftScope, type ShiftActionContext } from "./shift-scope";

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

/**
 * Lock a signup's shift and check it is in the rendered scope, under the lock. Returns the
 * signup's shift id. A signup on another event's shift is refused as missing.
 */
async function lockSignupShiftInScope(tx: Tx, { orgId, scope }: ShiftActionContext, signupId: string) {
  const signup = await tx.query.shiftSignups.findFirst({
    where: and(eq(shiftSignups.id, signupId), eq(shiftSignups.orgId, orgId)),
    columns: { shiftId: true },
  });
  if (!signup) throw new NotFoundError("Shift signup");
  const [locked] = await lockShiftRows(tx, orgId, [signup.shiftId]);
  assertShiftRowInScope(locked, scope, "Shift signup");
  return signup.shiftId;
}

export async function assignUserToShift(
  scopeToken: string,
  shiftId: string,
  userId: string,
  options?: { forceAssign?: boolean },
) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, scope } = await requireShiftScope(scopeToken);

      // Always verify the shift belongs to this org and scope, regardless of forceAssign. The
      // lock below re-checks the scope; this read only avoids answering for a foreign shift.
      const shift = await dbAdmin.query.shifts.findFirst({
        where: and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId)),
        columns: { shiftDate: true, eventId: true, year: true },
      });
      assertShiftRowInScope(shift && { event_id: shift.eventId, year: shift.year }, scope);
      if (!shift) throw new NotFoundError("Shift");

      if (!options?.forceAssign) {
        // The scope's travel dates (ADR-132): the event participation for an event shift, the
        // year's camp dates for an annual one — the same dates the member picker offers.
        const travel = await getShiftScopeTravel(orgId, userId, scope);

        if (travel.arrivalDate || travel.departureDate) {
          const validation = validateShiftAssignment(shift.shiftDate, {
            arrival_date: travel.arrivalDate,
            departure_date: travel.departureDate,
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
          // The scope check that counts: on the locked row, so a re-tagged shift cannot slip in.
          assertShiftRowInScope(locked.shift, scope);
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
export async function assignShelterToShift(
  scopeToken: string,
  shiftId: string,
  shelterId: string,
  options?: { forceAssign?: boolean },
) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, scope } = await requireShiftScope(scopeToken);

      // The shelter and its placements must belong to the rendered scope: another event's (or
      // another year's) shelter id must not staff this shift with its occupants.
      const shelter = await dbAdmin.query.shelters.findFirst({
        where: and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId), shelterScopeWhere(scope)),
        columns: { id: true },
      });
      if (!shelter) throw new NotFoundError("Shelter");

      const assignments = await dbAdmin
        .select({
          userId: shelterAssignments.userId,
          profileId: profiles.id,
          profileStatus: profiles.status,
        })
        .from(shelterAssignments)
        .innerJoin(profiles, and(eq(profiles.id, shelterAssignments.userId), eq(profiles.orgId, orgId)))
        .where(
          and(
            eq(shelterAssignments.shelterId, shelter.id),
            eq(shelterAssignments.orgId, orgId),
            shelterAssignmentScopeWhere(scope),
          ),
        );

      const activeOccupants = assignments.filter((a) => a.profileStatus === "active");

      if (activeOccupants.length === 0) {
        throw new ConflictError("No active members in this shelter");
      }

      const shift = await dbAdmin.query.shifts.findFirst({
        where: and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId)),
        columns: { shiftDate: true, eventId: true, year: true },
      });
      assertShiftRowInScope(shift && { event_id: shift.eventId, year: shift.year }, scope);
      if (!shift) throw new NotFoundError("Shift");

      const occupantUserIds = activeOccupants.map((a) => a.userId);
      // Same active-participant dates the member picker offers; participation is re-checked
      // under the shift lock below.
      const campYearMap = await scopeAttendance(orgId, scope, occupantUserIds);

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
          assertShiftRowInScope(locked.shift, scope);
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

export async function removeShiftSignup(scopeToken: string, signupId: string) {
  return withErrorHandling(
    async () => {
      const context = await requireShiftScope(scopeToken);

      await dbAdmin.transaction(async (tx) => {
        await lockSignupShiftInScope(tx, context, signupId);
        if (!(await removeShiftSignupAsAdmin(signupId, context.orgId, tx))) throw new NotFoundError("Shift signup");
      });

      invalidate.adminShifts();
    },
    { action: "removeShiftSignup" },
  );
}

export async function updateSignupRole(scopeToken: string, signupId: string, role: ShiftRole) {
  return withErrorHandling(
    async () => {
      const context = await requireShiftScope(scopeToken);

      await dbAdmin.transaction(async (tx) => {
        const shiftId = await lockSignupShiftInScope(tx, context, signupId);
        // The signup was read before the shift lock; a concurrent removal or move leaves no row
        // here, which must surface as missing rather than as a silent success.
        const updated = await tx
          .update(shiftSignups)
          .set({ role })
          .where(
            and(
              eq(shiftSignups.id, signupId),
              eq(shiftSignups.orgId, context.orgId),
              eq(shiftSignups.shiftId, shiftId),
            ),
          )
          .returning({ id: shiftSignups.id });
        if (updated.length === 0) throw new NotFoundError("Shift signup");
      });

      invalidate.adminShifts();
    },
    { action: "updateSignupRole" },
  );
}
