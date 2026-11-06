import { dbAdmin } from "@playa-os/db/client";
import { eventParticipations, memberCampYears, profiles, shelterAssignments, shelters } from "@playa-os/db/schema";
import { and, eq, inArray, isNull, ne, or, type SQL } from "drizzle-orm";

import type { ShiftScope } from "./scope";

const PLANNER_ROLES = ["member", "admin", "super_admin"] as const;
const memberColumns = {
  id: profiles.id,
  name: profiles.name,
  email: profiles.email,
  dietaryRestrictions: profiles.dietaryRestrictions,
  shiftCapabilities: profiles.shiftCapabilities,
};

function activeProfileWhere(orgId: string): SQL {
  return and(
    eq(profiles.orgId, orgId),
    eq(profiles.status, "active"),
    inArray(profiles.role, [...PLANNER_ROLES]),
  ) as SQL;
}

/**
 * Event path: confirmed participants who have not declined attendance — the same rule
 * `signup-guards.ts` applies before a member may take a shift. Travel dates come from
 * the participation row.
 */
async function loadEventMembers(orgId: string, eventId: string) {
  return dbAdmin
    .select({
      ...memberColumns,
      arrivalDate: eventParticipations.arrivalDate,
      departureDate: eventParticipations.departureDate,
    })
    .from(profiles)
    .innerJoin(
      eventParticipations,
      and(
        eq(eventParticipations.profileId, profiles.id),
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.eventId, eventId),
      ),
    )
    .where(
      and(
        activeProfileWhere(orgId),
        eq(eventParticipations.status, "confirmed"),
        or(isNull(eventParticipations.attendanceResponse), ne(eventParticipations.attendanceResponse, "not_attending")),
      ),
    );
}

/** Annual path: every active member, with travel dates from that year's `member_camp_years` row. */
async function loadAnnualMembers(orgId: string, year: number) {
  const [members, yearRows] = await Promise.all([
    dbAdmin.select(memberColumns).from(profiles).where(activeProfileWhere(orgId)),
    dbAdmin
      .select()
      .from(memberCampYears)
      .where(and(eq(memberCampYears.orgId, orgId), eq(memberCampYears.year, year))),
  ]);
  const dates = new Map(yearRows.map((row) => [row.userId, row]));
  return members.map((member) => ({
    ...member,
    arrivalDate: dates.get(member.id)?.arrivalDate ?? null,
    departureDate: dates.get(member.id)?.departureDate ?? null,
  }));
}

/** Event path keys on `event_id`; annual path is that year's untagged rows, so two events never mix. */
function shelterScopeWhere(orgId: string, scope: ShiftScope): SQL {
  const scoped = scope.eventId
    ? eq(shelters.eventId, scope.eventId)
    : and(eq(shelters.year, scope.year), isNull(shelters.eventId));
  return and(eq(shelters.orgId, orgId), scoped) as SQL;
}

function assignmentScopeWhere(orgId: string, scope: ShiftScope): SQL {
  const scoped = scope.eventId ? eq(shelterAssignments.eventId, scope.eventId) : isNull(shelterAssignments.eventId);
  return and(eq(shelterAssignments.orgId, orgId), scoped, shelterScopeWhere(orgId, scope)) as SQL;
}

function loadShelters(orgId: string, scope: ShiftScope) {
  return dbAdmin
    .select({ id: shelters.id, name: shelters.name, shelterType: shelters.shelterType })
    .from(shelters)
    .where(shelterScopeWhere(orgId, scope));
}

function loadAssignments(orgId: string, scope: ShiftScope) {
  return dbAdmin
    .select({ memberId: shelterAssignments.userId, shelterId: shelterAssignments.shelterId })
    .from(shelterAssignments)
    .innerJoin(shelters, and(eq(shelters.id, shelterAssignments.shelterId), eq(shelters.orgId, orgId)))
    .where(assignmentScopeWhere(orgId, scope));
}

/**
 * Member travel and shelter eligibility for shift planning, for one resolved scope (ADR-132).
 * The caller resolves the scope; this never picks a year itself.
 */
export async function getShiftPlannerData(orgId: string, scope: ShiftScope) {
  const eventId = scope.eventId || null;
  const [members, shelterRows, assignments] = await Promise.all([
    eventId ? loadEventMembers(orgId, eventId) : loadAnnualMembers(orgId, scope.year),
    loadShelters(orgId, scope),
    loadAssignments(orgId, scope),
  ]);
  const normalizedShelters = shelterRows.map((row) => ({ ...row, name: row.name || "Unnamed shelter" }));
  const sheltersById = new Map(normalizedShelters.map((row) => [row.id, row]));
  return {
    year: scope.year,
    eventId,
    shelters: normalizedShelters,
    members: members.map((member) => ({
      ...member,
      name: member.name || "Unknown",
      shelters: assignments.flatMap((assignment) => {
        const shelter = assignment.memberId === member.id ? sheltersById.get(assignment.shelterId) : undefined;
        return shelter ? [shelter] : [];
      }),
    })),
  };
}
