"use server";

import { dbAdmin } from "@playa-os/db/client";
import {
  organizations,
  profiles,
  shelterAssignments,
  shelters,
  shiftSignups,
  shifts,
  shiftTypes,
} from "@playa-os/db/schema";
import { QUOTA_COUNTING_STATUSES } from "@playa-os/portal-data/contracts/shift-signup";
import type { RosterMember, RosterShelter, ShelterForShift } from "@playa-os/portal-data/shifts/roster-types";
import { type ShiftScope, shiftScopeWhere } from "@playa-os/portal-data/shifts/scope";
import { getMemberShiftQuotaStatus, validateShiftAssignment } from "@playa-os/portal-data/shifts/utils";
import { and, eq, inArray, not } from "drizzle-orm";

import { type AttendanceDates, scopeAttendance } from "./scope-attendance";
import { shelterAssignmentScopeWhere, shelterScopeWhere } from "./shelter-scope-where";
import { requireShiftReadScope, shiftRowInScope } from "./shift-scope";

const MEMBER_ROLES = ["member", "admin", "super_admin"] as const;

/** Whether a member may be staffed in the scope: any member for annual, a participant for an event. */
const staffable = (scope: ShiftScope, attendance: AttendanceDates, memberId: string) =>
  !scope.eventId || attendance.has(memberId);

/**
 * Returns a list of members available for a specific shift date.
 * Filters out members who won't be on playa that day.
 */
export async function getAvailableMembersForShift(scopeToken: string, shiftDate: string) {
  const { orgId, scope } = await requireShiftReadScope(scopeToken);

  const members = await dbAdmin
    .select({
      id: profiles.id,
      name: profiles.name,
      email: profiles.email,
      dietaryRestrictions: profiles.dietaryRestrictions,
      shiftCapabilities: profiles.shiftCapabilities,
    })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), eq(profiles.status, "active"), inArray(profiles.role, MEMBER_ROLES)));

  const memberIds = members.map((m) => m.id);
  const campYearMap = await scopeAttendance(orgId, scope, memberIds);

  const availableMembers = members
    .filter((member) => staffable(scope, campYearMap, member.id))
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

export type { RosterMember, RosterShelter, ShelterForShift } from "@playa-os/portal-data/shifts/roster-types";

/**
 * Returns shelters with their occupants and per-member availability for a shift date.
 * Used by the "By Shelter" tab in the assign modal.
 */
export async function getAvailableSheltersForShift(scopeToken: string, shiftDate: string) {
  const { orgId, scope } = await requireShiftReadScope(scopeToken);

  const shelterRows = await dbAdmin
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
      and(
        eq(shelterAssignments.shelterId, shelters.id),
        eq(shelterAssignments.orgId, orgId),
        shelterAssignmentScopeWhere(scope),
      ),
    )
    .leftJoin(profiles, and(eq(profiles.id, shelterAssignments.userId), eq(profiles.orgId, orgId)))
    .where(and(shelterScopeWhere(scope), eq(shelters.orgId, orgId)))
    .orderBy(shelters.name);

  // Deduplicate user IDs before querying camp years
  const allUserIds = [...new Set(shelterRows.map((r) => r.assignmentUserId).filter(Boolean))] as string[];
  const campYearMap = await scopeAttendance(orgId, scope, allUserIds);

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
    if (!staffable(scope, campYearMap, row.assignmentUserId)) continue;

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
 * Returns members the rendered scope can staff who have no shift assignment in it.
 */
export async function getUnassignedMembers(scopeToken: string) {
  const { orgId, scope } = await requireShiftReadScope(scopeToken);

  const signupRows = await dbAdmin
    .select({ userId: shiftSignups.userId })
    .from(shiftSignups)
    .innerJoin(shifts, and(eq(shifts.id, shiftSignups.shiftId), eq(shifts.orgId, orgId)))
    .where(and(eq(shiftSignups.orgId, orgId), shiftScopeWhere(scope)));

  const assignedUserIds = new Set(signupRows.map((s) => s.userId));

  const members = await dbAdmin
    .select({
      id: profiles.id,
      name: profiles.name,
      dietaryRestrictions: profiles.dietaryRestrictions,
      shiftCapabilities: profiles.shiftCapabilities,
    })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), eq(profiles.status, "active"), inArray(profiles.role, MEMBER_ROLES)));

  const memberIds = members.map((m) => m.id);
  const campYearMap = await scopeAttendance(orgId, scope, memberIds);

  const unassignedMembers = members
    .filter((m) => !assignedUserIds.has(m.id) && staffable(scope, campYearMap, m.id))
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
export async function getShelterMatesForShift(scopeToken: string, shiftId: string) {
  const { orgId, scope } = await requireShiftReadScope(scopeToken);

  // Both queries below scope shelters and assignments to the shift's scope (the shift is checked
  // against it first). Without this, a member's prior-year or other-event placement drags in that
  // shelter's roster (PLA-371).
  const [shift] = await dbAdmin
    .select({ year: shifts.year, eventId: shifts.eventId })
    .from(shifts)
    .where(and(eq(shifts.id, shiftId), eq(shifts.orgId, orgId)));

  // Another event's shift reads as missing.
  if (!shift || !shiftRowInScope({ event_id: shift.eventId, year: shift.year }, scope)) {
    return { shelterMates: [], signedUpUserIds: [] };
  }

  const existingSignups = await dbAdmin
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

  const signedUpShelters = await dbAdmin
    .select({ shelterId: shelterAssignments.shelterId })
    .from(shelterAssignments)
    .innerJoin(shelters, and(eq(shelters.id, shelterAssignments.shelterId), eq(shelters.orgId, orgId)))
    .where(
      and(
        eq(shelterAssignments.orgId, orgId),
        shelterScopeWhere(scope),
        shelterAssignmentScopeWhere(scope),
        inArray(shelterAssignments.userId, signedUpUserIds),
      ),
    );

  if (signedUpShelters.length === 0) {
    return { shelterMates: [], signedUpUserIds };
  }

  const shelterIds = [...new Set(signedUpShelters.map((s) => s.shelterId))];

  const shelterMateRows = await dbAdmin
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
    .innerJoin(shelters, and(eq(shelters.id, shelterAssignments.shelterId), eq(shelters.orgId, orgId)))
    .innerJoin(profiles, and(eq(profiles.id, shelterAssignments.userId), eq(profiles.orgId, orgId)))
    .where(
      and(
        eq(shelterAssignments.orgId, orgId),
        shelterScopeWhere(scope),
        shelterAssignmentScopeWhere(scope),
        inArray(shelterAssignments.shelterId, shelterIds),
        not(inArray(shelterAssignments.userId, signedUpUserIds)),
        eq(profiles.status, "active"),
      ),
    );

  const result: Array<{
    user_id: string;
    profile: { id: string; name: string; email: string | null; status: string } | null;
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

/**
 * Fetches all active members grouped by shelter with shift quota status.
 * Used by the Roster tab for batch shift assignment.
 */
export async function fetchRosterWithQuotas(scopeToken: string): Promise<{ roster?: RosterShelter[]; error?: string }> {
  const { orgId, scope } = await requireShiftReadScope(scopeToken);

  const orgRow = await dbAdmin
    .select({ minMemberShifts: organizations.minMemberShifts })
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .limit(1);
  const minMemberShifts = orgRow[0]?.minMemberShifts ?? 0;

  const members = await dbAdmin
    .select({
      id: profiles.id,
      name: profiles.name,
    })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), eq(profiles.status, "active"), inArray(profiles.role, MEMBER_ROLES)));

  const memberIds = members.map((m) => m.id);
  if (memberIds.length === 0) return { roster: [] };

  const shelterAssignmentRows = await dbAdmin
    .select({
      userId: shelterAssignments.userId,
      shelterId: shelters.id,
      shelterName: shelters.name,
    })
    .from(shelterAssignments)
    .innerJoin(shelters, and(eq(shelters.id, shelterAssignments.shelterId), eq(shelters.orgId, orgId)))
    .where(
      and(
        eq(shelterAssignments.orgId, orgId),
        shelterScopeWhere(scope),
        shelterAssignmentScopeWhere(scope),
        inArray(shelterAssignments.userId, memberIds),
      ),
    );

  const memberShelterMap = new Map(
    shelterAssignmentRows.map((sa) => [sa.userId, { shelterId: sa.shelterId, shelterName: sa.shelterName }]),
  );

  const signupRows = await dbAdmin
    .select({
      userId: shiftSignups.userId,
      status: shiftSignups.status,
      shiftYear: shifts.year,
      shiftTypeName: shiftTypes.name,
    })
    .from(shiftSignups)
    // Scope the joins to orgId too, not just the WHERE. This runs on dbAdmin, so
    // RLS is bypassed and a shift_signups row pointing at another org's shift
    // would otherwise join that org's data straight into the roster.
    .innerJoin(shifts, and(eq(shifts.id, shiftSignups.shiftId), eq(shifts.orgId, orgId)))
    .innerJoin(shiftTypes, and(eq(shiftTypes.id, shifts.shiftTypeId), eq(shiftTypes.orgId, orgId)))
    .where(
      and(
        eq(shiftSignups.orgId, orgId),
        // Confirmed-only dropped `completed` signups — the fulfilled end state —
        // so members who had actually worked their shifts were counted short of
        // the quota (PLA-372). The status set lives in the signup contract.
        inArray(shiftSignups.status, [...QUOTA_COUNTING_STATUSES]),
        shiftScopeWhere(scope),
        inArray(shiftSignups.userId, memberIds),
      ),
    );

  const memberSignupsMap = new Map<string, Array<{ shift_type_name: string; status: string }>>();
  for (const row of signupRows) {
    const existing = memberSignupsMap.get(row.userId) || [];
    existing.push({
      shift_type_name: row.shiftTypeName || "",
      // Carry the real status through. The old `|| "confirmed"` fallback was
      // harmless when the query was confirmed-only, but now that `completed`
      // rows are selected too it would relabel them — and the quota helper
      // filters on this value.
      status: row.status ?? "",
    });
    memberSignupsMap.set(row.userId, existing);
  }

  const campYearMap = await scopeAttendance(orgId, scope, memberIds);

  const shelterGroupMap = new Map<string | null, { shelterName: string | null; members: RosterMember[] }>();

  for (const member of members) {
    if (!staffable(scope, campYearMap, member.id)) continue;
    const shelterInfo = memberShelterMap.get(member.id);
    const shelterId = shelterInfo?.shelterId ?? null;
    const shelterName = shelterInfo?.shelterName ?? null;

    // Pass the real status through rather than relabelling every row "confirmed".
    // Same counts today, since the query already restricts to
    // QUOTA_COUNTING_STATUSES — but the hardcoded value would silently keep
    // counting everything if that set were ever widened.
    const yearSignups = memberSignupsMap.get(member.id) || [];

    const quota = getMemberShiftQuotaStatus(yearSignups, minMemberShifts);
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
