"use server";

import { format, parseISO } from "date-fns";
import { and, eq, inArray, not, sql } from "drizzle-orm";

import { EVENTS, track } from "@/lib/analytics";
import { requireOrgContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import {
  memberCampYears,
  profiles,
  shelterAssignments,
  shelters,
  shiftSignups,
  shifts,
  shiftTypes,
} from "@/lib/drizzle/schema/schema";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { pushNoop, sendPush } from "@/lib/notifications/push";

import { getMemberShiftQuotaStatus, validateShiftAssignment } from "./utils";

/** Fire-and-forget: notify a member they were assigned to a shift (push only). Email is handled by third-party. */
async function notifyMemberOfShiftAssignment(shiftId: string, userId: string) {
  const shift = await db.query.shifts.findFirst({
    where: eq(shifts.id, shiftId),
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

export async function createShiftType(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();

      const name = formData.get("name") as string;
      const description = formData.get("description") as string;
      const durationHours = parseFloat(formData.get("duration_hours") as string);

      await db.insert(shiftTypes).values({
        name,
        description,
        durationHours: String(durationHours),
        orgId,
      });

      invalidate.adminShifts();
    },
    { action: "createShiftType" },
  );
}

export async function updateShiftType(
  shiftTypeId: string,
  updates: {
    name?: string;
    description?: string;
    duration_hours?: number;
  },
) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();

      const updateValues: Record<string, unknown> = {};
      if (updates.name !== undefined) updateValues.name = updates.name;
      if (updates.description !== undefined) updateValues.description = updates.description;
      if (updates.duration_hours !== undefined) updateValues.durationHours = String(updates.duration_hours);

      await db
        .update(shiftTypes)
        .set(updateValues)
        .where(and(eq(shiftTypes.id, shiftTypeId), eq(shiftTypes.orgId, orgId)));

      invalidate.adminShifts();
    },
    { action: "updateShiftType" },
  );
}

export async function deleteShiftType(shiftTypeId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();

      // Check if any shifts use this type
      const usageCount = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(shifts)
        .where(and(eq(shifts.shiftTypeId, shiftTypeId), eq(shifts.orgId, orgId)));

      if (usageCount[0]?.count > 0) {
        throw new ConflictError(
          `Cannot delete: ${usageCount[0].count} shift(s) use this type. Delete those shifts first.`,
        );
      }

      await db.delete(shiftTypes).where(and(eq(shiftTypes.id, shiftTypeId), eq(shiftTypes.orgId, orgId)));

      invalidate.adminShifts();
    },
    { action: "deleteShiftType" },
  );
}

export async function createShift(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();

      const shiftTypeId = formData.get("shift_type_id") as string;
      const shiftDate = formData.get("shift_date") as string;
      const startTime = formData.get("start_time") as string;
      const endTime = formData.get("end_time") as string;
      const maxSlots = parseInt(formData.get("max_slots") as string, 10);
      const notes = formData.get("notes") as string;
      const year = new Date().getFullYear();

      await db.insert(shifts).values({
        shiftTypeId,
        shiftDate,
        startTime,
        endTime,
        maxSlots,
        notes,
        year,
        orgId,
      });

      invalidate.adminShifts();
    },
    { action: "createShift" },
  );
}

export async function bulkCreateShifts(
  shiftTypeId: string,
  dates: string[],
  startTime: string,
  endTime: string,
  maxSlots: number,
) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();
      const year = new Date().getFullYear();

      const shiftValues = dates.map((date) => ({
        shiftTypeId,
        shiftDate: date,
        startTime,
        endTime,
        maxSlots,
        year,
        orgId,
      }));

      await db.insert(shifts).values(shiftValues);

      invalidate.adminShifts();
    },
    { action: "bulkCreateShifts" },
  );
}

export async function deleteShift(shiftId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();

      // First delete signups — abort if this fails to prevent orphaned data
      await db.delete(shiftSignups).where(and(eq(shiftSignups.shiftId, shiftId), eq(shiftSignups.orgId, orgId)));

      await db.delete(shifts).where(and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId)));

      invalidate.adminShifts();
    },
    { action: "deleteShift" },
  );
}

export async function updateShift(
  shiftId: string,
  updates: { max_slots?: number; notes?: string; start_time?: string; end_time?: string },
) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();

      const updateValues: Record<string, unknown> = {};
      if (updates.max_slots !== undefined) updateValues.maxSlots = updates.max_slots;
      if (updates.notes !== undefined) updateValues.notes = updates.notes;
      if (updates.start_time !== undefined) updateValues.startTime = updates.start_time;
      if (updates.end_time !== undefined) updateValues.endTime = updates.end_time;

      await db
        .update(shifts)
        .set(updateValues)
        .where(and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId)));

      invalidate.adminShifts();
    },
    { action: "updateShift" },
  );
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

      // If not force-assigning, validate the assignment
      if (!options?.forceAssign) {
        // Get shift details
        const shift = await db.query.shifts.findFirst({
          where: and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId)),
          columns: { shiftDate: true },
        });

        // Get member travel dates from member_camp_years
        const currentYear = new Date().getFullYear();
        const campYear = await db.query.memberCampYears.findFirst({
          where: and(
            eq(memberCampYears.userId, userId),
            eq(memberCampYears.year, currentYear),
            eq(memberCampYears.orgId, orgId),
          ),
          columns: { arrivalDate: true, departureDate: true },
        });

        if (shift && campYear) {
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

      notifyMemberOfShiftAssignment(shiftId, userId);

      invalidate.adminShifts();
      track(adminUserId, EVENTS.SHIFT_ASSIGNMENT_CREATED, { shiftId, userId });
    },
    { action: "assignUserToShift" },
  );
}

// Alias for backward compatibility
export const assignMemberToShift = assignUserToShift;

/**
 * Returns a list of members available for a specific shift date.
 * Filters out members who won't be on playa that day.
 * Includes dietary_restrictions for dietary filter per NotebookLM.
 * Includes shift_capabilities for role capability filter per NotebookLM.
 */
export async function getAvailableMembersForShift(shiftDate: string) {
  const { orgId } = await requireOrgContext();
  const currentYear = new Date().getFullYear();

  // Get all active members with dietary restrictions and shift capabilities
  const members = await db
    .select({
      id: profiles.id,
      name: profiles.name,
      email: profiles.email,
      dietaryRestrictions: profiles.dietaryRestrictions,
      shiftCapabilities: profiles.shiftCapabilities,
    })
    .from(profiles)
    .where(
      and(
        eq(profiles.orgId, orgId),
        eq(profiles.status, "active"),
        inArray(profiles.role, ["member", "admin", "super_admin"]),
      ),
    );

  // Fetch travel dates from member_camp_years for the current year
  const memberIds = members.map((m) => m.id);
  const campYears =
    memberIds.length > 0
      ? await db
          .select({
            userId: memberCampYears.userId,
            arrivalDate: memberCampYears.arrivalDate,
            departureDate: memberCampYears.departureDate,
          })
          .from(memberCampYears)
          .where(
            and(
              eq(memberCampYears.year, currentYear),
              eq(memberCampYears.orgId, orgId),
              inArray(memberCampYears.userId, memberIds),
            ),
          )
      : [];

  const campYearMap = new Map(
    campYears.map((cy) => [cy.userId, { arrival_date: cy.arrivalDate, departure_date: cy.departureDate }]),
  );

  // Filter members who are present on the shift date, merging travel dates
  const availableMembers = members
    .map((member) => {
      const dates = campYearMap.get(member.id);
      return {
        id: member.id,
        name: member.name ?? "Unknown",
        email: member.email,
        dietary_restrictions: member.dietaryRestrictions,
        shift_capabilities: member.shiftCapabilities,
        arrival_date: dates?.arrival_date ?? null,
        departure_date: dates?.departure_date ?? null,
      };
    })
    .filter((member) => {
      const validation = validateShiftAssignment(shiftDate, {
        arrival_date: member.arrival_date,
        departure_date: member.departure_date,
      });
      return validation.valid;
    });

  return { members: availableMembers };
}

export interface ShelterForShift {
  id: string;
  name: string;
  shelter_type: string;
  members: Array<{
    id: string;
    name: string;
    available: boolean;
    reason?: string;
  }>;
  allAvailable: boolean;
  availableCount: number;
}

/**
 * Returns shelters with their occupants and per-member availability for a shift date.
 * Used by the "By Shelter" tab in the assign modal.
 */
export async function getAvailableSheltersForShift(shiftDate: string) {
  const { orgId } = await requireOrgContext();
  const year = new Date().getFullYear();

  // Get shelters with occupants for the current year
  const shelterRows = await db
    .select({
      shelterId: shelters.id,
      shelterName: shelters.name,
      shelterType: shelters.shelterType,
      assignmentUserId: shelterAssignments.userId,
      profileId: profiles.id,
      profileName: profiles.name,
      profileStatus: profiles.status,
    })
    .from(shelters)
    .leftJoin(shelterAssignments, eq(shelterAssignments.shelterId, shelters.id))
    .leftJoin(profiles, eq(profiles.id, shelterAssignments.userId))
    .where(and(eq(shelters.year, year), eq(shelters.orgId, orgId)))
    .orderBy(shelters.name);

  // Collect all user IDs from shelter assignments to fetch travel dates
  const allUserIds: string[] = [];
  for (const row of shelterRows) {
    if (row.assignmentUserId) allUserIds.push(row.assignmentUserId);
  }

  // Fetch travel dates from member_camp_years for all occupants
  const campYears =
    allUserIds.length > 0
      ? await db
          .select({
            userId: memberCampYears.userId,
            arrivalDate: memberCampYears.arrivalDate,
            departureDate: memberCampYears.departureDate,
          })
          .from(memberCampYears)
          .where(
            and(
              eq(memberCampYears.year, year),
              eq(memberCampYears.orgId, orgId),
              inArray(memberCampYears.userId, allUserIds),
            ),
          )
      : [];

  const campYearMap = new Map(
    campYears.map((cy) => [cy.userId, { arrival_date: cy.arrivalDate, departure_date: cy.departureDate }]),
  );

  // Group rows by shelter and transform into ShelterForShift[]
  const shelterMap = new Map<
    string,
    {
      name: string;
      shelterType: string;
      members: Array<{ id: string; name: string; available: boolean; reason?: string }>;
    }
  >();

  for (const row of shelterRows) {
    if (!row.assignmentUserId || !row.profileId || row.profileStatus !== "active") continue;

    let entry = shelterMap.get(row.shelterId);
    if (!entry) {
      entry = {
        name: row.shelterName || "Unnamed Shelter",
        shelterType: row.shelterType,
        members: [],
      };
      shelterMap.set(row.shelterId, entry);
    }

    const dates = campYearMap.get(row.assignmentUserId);
    const validation = validateShiftAssignment(shiftDate, {
      arrival_date: dates?.arrival_date ?? null,
      departure_date: dates?.departure_date ?? null,
    });

    entry.members.push({
      id: row.profileId,
      name: row.profileName || "Unknown",
      available: validation.valid,
      reason: validation.valid ? undefined : validation.error,
    });
  }

  const result: ShelterForShift[] = [...shelterMap.entries()]
    .filter(([, s]) => s.members.length > 0)
    .map(([id, s]) => ({
      id,
      name: s.name,
      shelter_type: s.shelterType,
      members: s.members,
      allAvailable: s.members.length > 0 && s.members.every((m) => m.available),
      availableCount: s.members.filter((m) => m.available).length,
    }));

  return { shelters: result };
}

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
      const currentYear = new Date().getFullYear();

      // Get shelter occupants with their profile status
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

      // Get shift date for validation
      const shift = await db.query.shifts.findFirst({
        where: and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId)),
        columns: { shiftDate: true },
      });

      if (!shift) throw new NotFoundError("Shift");

      // Fetch travel dates from member_camp_years for all occupants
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
            eq(memberCampYears.year, currentYear),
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
        notifyMemberOfShiftAssignment(shiftId, userId);
      }

      invalidate.adminShifts();
      return { assignedCount, skippedCount };
    },
    { action: "assignShelterToShift" },
  );
}

/**
 * Returns members who don't have any shift assignments for the current year.
 * Per NotebookLM: Unassigned Member Sidebar
 */
export async function getUnassignedMembers() {
  const { orgId } = await requireOrgContext();
  const year = new Date().getFullYear();

  // Get all member IDs who have confirmed signups this year
  const signupRows = await db
    .select({ userId: shiftSignups.userId })
    .from(shiftSignups)
    .innerJoin(shifts, eq(shifts.id, shiftSignups.shiftId))
    .where(and(eq(shiftSignups.status, "confirmed"), eq(shifts.year, year), eq(shiftSignups.orgId, orgId)));

  const assignedUserIds = new Set(signupRows.map((s) => s.userId));

  // Get all active members (including super_admins)
  const members = await db
    .select({
      id: profiles.id,
      name: profiles.name,
      dietaryRestrictions: profiles.dietaryRestrictions,
      shiftCapabilities: profiles.shiftCapabilities,
    })
    .from(profiles)
    .where(
      and(
        eq(profiles.orgId, orgId),
        eq(profiles.status, "active"),
        inArray(profiles.role, ["member", "admin", "super_admin"]),
      ),
    );

  // Fetch travel dates from member_camp_years for the current year
  const memberIds = members.map((m) => m.id);
  const campYears =
    memberIds.length > 0
      ? await db
          .select({
            userId: memberCampYears.userId,
            arrivalDate: memberCampYears.arrivalDate,
            departureDate: memberCampYears.departureDate,
          })
          .from(memberCampYears)
          .where(
            and(
              eq(memberCampYears.year, year),
              eq(memberCampYears.orgId, orgId),
              inArray(memberCampYears.userId, memberIds),
            ),
          )
      : [];

  const campYearMap = new Map(
    campYears.map((cy) => [cy.userId, { arrival_date: cy.arrivalDate, departure_date: cy.departureDate }]),
  );

  // Filter to only unassigned members, merging travel dates
  const unassignedMembers = members
    .filter((m) => !assignedUserIds.has(m.id))
    .map((m) => {
      const dates = campYearMap.get(m.id);
      return {
        id: m.id,
        name: m.name,
        dietary_restrictions: m.dietaryRestrictions,
        shift_capabilities: m.shiftCapabilities,
        arrival_date: dates?.arrival_date ?? null,
        departure_date: dates?.departure_date ?? null,
      };
    });

  return { members: unassignedMembers };
}

/**
 * Returns members who share the same shelter with anyone already signed up for a shift.
 * Encourages shelter-mates to work together on shifts.
 */
export async function getShelterMatesForShift(shiftId: string) {
  const { orgId } = await requireOrgContext();

  // Get users already signed up for this shift
  const existingSignups = await db
    .select({ userId: shiftSignups.userId })
    .from(shiftSignups)
    .where(
      and(
        eq(shiftSignups.shiftId, shiftId),
        eq(shiftSignups.orgId, orgId),
        inArray(shiftSignups.status, ["signed_up", "confirmed"]),
      ),
    );

  if (existingSignups.length === 0) {
    return { shelterMates: [], signedUpUserIds: [] };
  }

  const signedUpUserIds = existingSignups.map((s) => s.userId);

  // Get shelters for signed-up users
  const signedUpShelters = await db
    .select({ shelterId: shelterAssignments.shelterId })
    .from(shelterAssignments)
    .where(and(eq(shelterAssignments.orgId, orgId), inArray(shelterAssignments.userId, signedUpUserIds)));

  if (signedUpShelters.length === 0) {
    return { shelterMates: [], signedUpUserIds };
  }

  const shelterIds = [...new Set(signedUpShelters.map((s) => s.shelterId))];

  // Get all other members in those same shelters
  const shelterMateRows = await db
    .select({
      userId: shelterAssignments.userId,
      shelterId: shelterAssignments.shelterId,
      shelterName: shelters.name,
      profileId: profiles.id,
      profileName: profiles.name,
      profileEmail: profiles.email,
      profileStatus: profiles.status,
    })
    .from(shelterAssignments)
    .innerJoin(shelters, eq(shelters.id, shelterAssignments.shelterId))
    .innerJoin(profiles, eq(profiles.id, shelterAssignments.userId))
    .where(
      and(
        eq(shelterAssignments.orgId, orgId),
        inArray(shelterAssignments.shelterId, shelterIds),
        not(inArray(shelterAssignments.userId, signedUpUserIds)),
      ),
    );

  const result: Array<{
    user_id: string;
    profile: { id: string; name: string; email: string; status: string } | null;
    shelter_name: string;
  }> = [];

  for (const sm of shelterMateRows) {
    if (sm.profileStatus === "active") {
      result.push({
        user_id: sm.userId,
        profile: {
          id: sm.profileId,
          name: sm.profileName || "Unknown",
          email: sm.profileEmail,
          status: sm.profileStatus,
        },
        shelter_name: sm.shelterName || "Unknown",
      });
    }
  }

  return {
    shelterMates: result,
    signedUpUserIds,
  };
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

/**
 * Clear all shifts for a specific date.
 * Per NotebookLM: Bulk Edit - clear day
 */
export async function clearShiftsForDate(date: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();
      const year = new Date().getFullYear();

      // Get all shifts on this date
      const dateShifts = await db
        .select({ id: shifts.id })
        .from(shifts)
        .where(and(eq(shifts.shiftDate, date), eq(shifts.year, year), eq(shifts.orgId, orgId)));

      if (dateShifts.length === 0) {
        return { deletedCount: 0 };
      }

      // Delete each shift (deleteShift handles signups internally)
      let deletedCount = 0;
      for (const shift of dateShifts) {
        const result = await deleteShift(shift.id);
        if (result.success) {
          deletedCount++;
        }
      }

      return { deletedCount };
    },
    { action: "clearShiftsForDate" },
  );
}

/**
 * Copy all shifts from one date to another.
 * Per NotebookLM: Bulk Edit - copy day structure
 */
export async function copyShiftDay(sourceDate: string, targetDate: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();
      const year = new Date().getFullYear();

      // Get all shifts from source date
      const sourceShifts = await db
        .select({
          shiftTypeId: shifts.shiftTypeId,
          startTime: shifts.startTime,
          endTime: shifts.endTime,
          maxSlots: shifts.maxSlots,
          notes: shifts.notes,
        })
        .from(shifts)
        .where(and(eq(shifts.shiftDate, sourceDate), eq(shifts.year, year), eq(shifts.orgId, orgId)));

      if (sourceShifts.length === 0) {
        throw new ValidationError("No shifts found on source date");
      }

      // Create copies on target date
      const newShifts = sourceShifts.map((s) => ({
        shiftTypeId: s.shiftTypeId,
        shiftDate: targetDate,
        startTime: s.startTime,
        endTime: s.endTime,
        maxSlots: s.maxSlots,
        notes: s.notes,
        year,
        orgId,
      }));

      await db.insert(shifts).values(newShifts);

      invalidate.adminShifts();
      return { copiedCount: newShifts.length };
    },
    { action: "copyShiftDay" },
  );
}

/**
 * Publish shift assignments by sending email notifications to all members with confirmed signups.
 * Per NotebookLM: Publish/Notify button
 */
export async function publishShiftAssignments() {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();
      const year = new Date().getFullYear();

      // Get all shifts with confirmed signups and member details
      const rows = await db
        .select({
          shiftId: shifts.id,
          shiftDate: shifts.shiftDate,
          startTime: shifts.startTime,
          endTime: shifts.endTime,
          shiftTypeName: shiftTypes.name,
          signupUserId: shiftSignups.userId,
          signupStatus: shiftSignups.status,
          signupRole: shiftSignups.role,
          profileName: profiles.name,
          profileEmail: profiles.email,
        })
        .from(shifts)
        .innerJoin(shiftTypes, eq(shiftTypes.id, shifts.shiftTypeId))
        .innerJoin(shiftSignups, eq(shiftSignups.shiftId, shifts.id))
        .innerJoin(profiles, eq(profiles.id, shiftSignups.userId))
        .where(and(eq(shifts.year, year), eq(shifts.orgId, orgId)));

      if (rows.length === 0) {
        throw new ValidationError("No confirmed shift assignments to notify");
      }

      // Group shifts by member
      const memberShifts: Map<
        string,
        {
          email: string;
          name: string;
          userId: string;
          shifts: Array<{
            shiftId: string;
            shiftType: string;
            shiftDate: string;
            rawDate: string;
            startTime: string;
            endTime: string;
            role?: string;
          }>;
        }
      > = new Map();

      for (const row of rows) {
        if (row.signupStatus !== "confirmed") continue;
        if (!row.profileEmail) continue;

        const existing = memberShifts.get(row.signupUserId);
        const shiftInfo = {
          shiftId: row.shiftId,
          shiftType: row.shiftTypeName || "Unknown",
          shiftDate: format(parseISO(row.shiftDate), "EEEE, MMMM d"),
          rawDate: row.shiftDate,
          startTime: row.startTime?.slice(0, 5) || "09:00",
          endTime: row.endTime?.slice(0, 5) || "12:00",
          role: row.signupRole || undefined,
        };

        if (existing) {
          existing.shifts.push(shiftInfo);
        } else {
          memberShifts.set(row.signupUserId, {
            email: row.profileEmail,
            name: row.profileName || "Camper",
            userId: row.signupUserId,
            shifts: [shiftInfo],
          });
        }
      }

      if (memberShifts.size === 0) {
        throw new ValidationError("No confirmed shift assignments to notify");
      }

      // Shift assignment emails are handled by a third-party service.
      await db
        .update(shifts)
        .set({ isPublished: true })
        .where(and(eq(shifts.year, year), eq(shifts.orgId, orgId)));

      for (const member of memberShifts.values()) {
        sendPush({
          userIds: [member.userId],
          title: "Shift Assignments Published",
          body: "Your shift assignments are available",
          category: "shift_assignment_notification",
        }).catch(pushNoop);
      }

      return {
        notificationsSent: 0,
        notificationsFailed: 0,
        totalMembers: memberShifts.size,
      };
    },
    { action: "publishShiftAssignments" },
  );
}

// Types for the roster view
export interface RosterMember {
  id: string;
  name: string;
  arrival_date: string | null;
  departure_date: string | null;
  quota: {
    serviceComplete: boolean;
    dinnerComplete: boolean;
    status: "complete" | "incomplete" | "none";
    serviceCount: number;
    dinnerCount: number;
  };
}

export interface RosterShelter {
  shelterId: string | null;
  shelterName: string | null;
  members: RosterMember[];
}

/**
 * Fetches all active members grouped by shelter with shift quota status.
 * Used by the Roster tab for batch shift assignment.
 */
export async function fetchRosterWithQuotas(): Promise<{ roster?: RosterShelter[]; error?: string }> {
  const { orgId } = await requireOrgContext();
  const year = new Date().getFullYear();

  // Fetch active members
  const members = await db
    .select({
      id: profiles.id,
      name: profiles.name,
    })
    .from(profiles)
    .where(
      and(
        eq(profiles.orgId, orgId),
        eq(profiles.status, "active"),
        inArray(profiles.role, ["member", "admin", "super_admin"]),
      ),
    );

  const memberIds = members.map((m) => m.id);
  if (memberIds.length === 0) return { roster: [] };

  // Fetch shelter assignments for members
  const shelterAssignmentRows = await db
    .select({
      userId: shelterAssignments.userId,
      shelterId: shelters.id,
      shelterName: shelters.name,
    })
    .from(shelterAssignments)
    .innerJoin(shelters, eq(shelters.id, shelterAssignments.shelterId))
    .where(and(eq(shelterAssignments.orgId, orgId), inArray(shelterAssignments.userId, memberIds)));

  const memberShelterMap = new Map(
    shelterAssignmentRows.map((sa) => [sa.userId, { shelterId: sa.shelterId, shelterName: sa.shelterName }]),
  );

  // Fetch confirmed shift signups for this year with shift type info
  const signupRows = await db
    .select({
      userId: shiftSignups.userId,
      status: shiftSignups.status,
      shiftYear: shifts.year,
      shiftTypeName: shiftTypes.name,
    })
    .from(shiftSignups)
    .innerJoin(shifts, eq(shifts.id, shiftSignups.shiftId))
    .innerJoin(shiftTypes, eq(shiftTypes.id, shifts.shiftTypeId))
    .where(
      and(
        eq(shiftSignups.orgId, orgId),
        eq(shiftSignups.status, "confirmed"),
        eq(shifts.year, year),
        inArray(shiftSignups.userId, memberIds),
      ),
    );

  // Group signups by member
  const memberSignupsMap = new Map<string, Array<{ shift_type_name: string; status: string }>>();
  for (const row of signupRows) {
    const existing = memberSignupsMap.get(row.userId) || [];
    existing.push({
      shift_type_name: row.shiftTypeName || "",
      status: row.status || "confirmed",
    });
    memberSignupsMap.set(row.userId, existing);
  }

  // Fetch travel dates from member_camp_years for all members
  const campYears = await db
    .select({
      userId: memberCampYears.userId,
      arrivalDate: memberCampYears.arrivalDate,
      departureDate: memberCampYears.departureDate,
    })
    .from(memberCampYears)
    .where(
      and(eq(memberCampYears.year, year), eq(memberCampYears.orgId, orgId), inArray(memberCampYears.userId, memberIds)),
    );

  const campYearMap = new Map(
    campYears.map((cy) => [cy.userId, { arrival_date: cy.arrivalDate, departure_date: cy.departureDate }]),
  );

  // Build shelter -> member hierarchy
  const shelterGroupMap = new Map<string | null, { shelterName: string | null; members: RosterMember[] }>();

  for (const member of members) {
    const shelterInfo = memberShelterMap.get(member.id);
    const shelterId = shelterInfo?.shelterId ?? null;
    const shelterName = shelterInfo?.shelterName ?? null;

    const yearSignups = (memberSignupsMap.get(member.id) || []).map((s) => ({
      shift_type_name: s.shift_type_name,
      status: "confirmed",
    }));

    const quota = getMemberShiftQuotaStatus(yearSignups);
    const dates = campYearMap.get(member.id);

    const rosterMember: RosterMember = {
      id: member.id,
      name: member.name || "Unknown",
      arrival_date: dates?.arrival_date ?? null,
      departure_date: dates?.departure_date ?? null,
      quota,
    };

    let shelterEntry = shelterGroupMap.get(shelterId);
    if (!shelterEntry) {
      shelterEntry = { shelterName, members: [] };
      shelterGroupMap.set(shelterId, shelterEntry);
    }
    shelterEntry.members.push(rosterMember);
  }

  // Convert map to sorted array, named shelters first, null last
  const roster: RosterShelter[] = [...shelterGroupMap.entries()]
    .sort((a, b) => {
      if (a[0] === null) return 1;
      if (b[0] === null) return -1;
      return (a[1].shelterName || "").localeCompare(b[1].shelterName || "");
    })
    .map(([sId, s]) => ({
      shelterId: sId,
      shelterName: s.shelterName,
      members: s.members.sort((a, b) => a.name.localeCompare(b.name)),
    }));

  return { roster };
}
