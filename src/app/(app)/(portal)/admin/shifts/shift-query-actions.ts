"use server";

import { and, eq, inArray, not } from "drizzle-orm";

import { requireOrgContext } from "@/lib/auth/clerk";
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

import { getMemberShiftQuotaStatus, validateShiftAssignment } from "./utils";

/**
 * Returns a list of members available for a specific shift date.
 * Filters out members who won't be on playa that day.
 */
export async function getAvailableMembersForShift(shiftDate: string) {
  const { orgId } = await requireOrgContext();
  const currentYear = new Date().getFullYear();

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
    .leftJoin(
      shelterAssignments,
      and(eq(shelterAssignments.shelterId, shelters.id), eq(shelterAssignments.orgId, orgId)),
    )
    .leftJoin(profiles, eq(profiles.id, shelterAssignments.userId))
    .where(and(eq(shelters.year, year), eq(shelters.orgId, orgId)))
    .orderBy(shelters.name);

  // Deduplicate user IDs before querying camp years
  const allUserIds = [...new Set(shelterRows.map((r) => r.assignmentUserId).filter(Boolean))] as string[];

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
 * Returns members who don't have any shift assignments for the current year.
 */
export async function getUnassignedMembers() {
  const { orgId } = await requireOrgContext();
  const year = new Date().getFullYear();

  const signupRows = await db
    .select({ userId: shiftSignups.userId })
    .from(shiftSignups)
    .innerJoin(shifts, eq(shifts.id, shiftSignups.shiftId))
    .where(and(eq(shiftSignups.orgId, orgId), eq(shifts.year, year)));

  const assignedUserIds = new Set(signupRows.map((s) => s.userId));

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

  const signedUpShelters = await db
    .select({ shelterId: shelterAssignments.shelterId })
    .from(shelterAssignments)
    .where(and(eq(shelterAssignments.orgId, orgId), inArray(shelterAssignments.userId, signedUpUserIds)));

  if (signedUpShelters.length === 0) {
    return { shelterMates: [], signedUpUserIds };
  }

  const shelterIds = [...new Set(signedUpShelters.map((s) => s.shelterId))];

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
        eq(profiles.status, "active"),
      ),
    );

  const result: Array<{
    user_id: string;
    profile: { id: string; name: string; email: string; status: string } | null;
    shelter_name: string;
  }> = [];

  for (const sm of shelterMateRows) {
    result.push({
      user_id: sm.userId,
      profile: {
        id: sm.profileId,
        name: sm.profileName || "Unknown",
        email: sm.profileEmail || "",
        status: sm.profileStatus || "active",
      },
      shelter_name: sm.shelterName || "Unknown",
    });
  }

  return {
    shelterMates: result,
    signedUpUserIds,
  };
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

  const shelterAssignmentRows = await db
    .select({
      userId: shelterAssignments.userId,
      shelterId: shelters.id,
      shelterName: shelters.name,
    })
    .from(shelterAssignments)
    .innerJoin(shelters, eq(shelters.id, shelterAssignments.shelterId))
    .where(
      and(eq(shelterAssignments.orgId, orgId), eq(shelters.year, year), inArray(shelterAssignments.userId, memberIds)),
    );

  const memberShelterMap = new Map(
    shelterAssignmentRows.map((sa) => [sa.userId, { shelterId: sa.shelterId, shelterName: sa.shelterName }]),
  );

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

  const memberSignupsMap = new Map<string, Array<{ shift_type_name: string; status: string }>>();
  for (const row of signupRows) {
    const existing = memberSignupsMap.get(row.userId) || [];
    existing.push({
      shift_type_name: row.shiftTypeName || "",
      status: row.status || "confirmed",
    });
    memberSignupsMap.set(row.userId, existing);
  }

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
