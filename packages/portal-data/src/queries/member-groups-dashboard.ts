import { dbAdmin } from "@playa-os/db/client";
import {
  eventParticipations,
  memberCampYears,
  memberGroupMembers,
  profiles,
  shiftSignups,
  shifts,
  shiftTypes,
} from "@playa-os/db/schema";
import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import { and, count, eq, gte, inArray, isNull, or, type SQL } from "drizzle-orm";

import type { ParticipationScope } from "../participation/write";
import { shiftScopeWhere } from "../shifts/scope";

/**
 * Leader dashboard data (PLA-973).
 *
 * Deliberately does NOT reuse `fetchAllMemberReadiness`: that query filters
 * `p.status IN ('active','approved')`, and leader-ingested members are created
 * `registered` (cap-free), so every member a leader added would be invisible in their own
 * dashboard — the exact people it exists to show.
 *
 * "Completeness" here is scoped to the fields a LEADER can see and act on, not the camp's
 * full onboarding gate set. A leader cannot resolve someone's waiver or dues, so grading
 * them on it would be noise; they can chase a missing phone number or arrival date.
 */

/** The fields a leader is responsible for. Mirrors LEADER_EDITABLE_* in member-groups-edit. */
const LEADER_TRACKED_FIELDS = [
  "phone",
  "emergencyContactName",
  "emergencyContactPhone",
  "tshirtSize",
  "arrivalDate",
  "departureDate",
] as const;

export interface GroupMemberDashboardRow {
  profileId: string;
  name: string;
  email: string | null;
  membershipStatus: string;
  role: string;
  /** No account yet / invited / active — derived from real signals, not profile status. */
  accountState: "no_account" | "invited" | "active";
  /**
   * Whether the member takes part in the scope. Event path: they hold a member-visible
   * participation in the event. Annual path: always true, as before events existed.
   */
  participating: boolean;
  /** Travel dates for the scope: the event participation, or the annual camp-year row. */
  arrivalDate: string | null;
  departureDate: string | null;
  /** Which leader-trackable fields are still blank. Dates are not tracked for a non-participant. */
  missingFields: string[];
  /** Signups in the scope. There is no camp-wide shift requirement in the schema,
   *  so this is a COUNT, not a fraction — inventing a denominator would be a lie. */
  shiftCount: number;
}

export interface GroupDashboard {
  members: GroupMemberDashboardRow[];
  /** Members taking part in the scope (every member on the annual path). */
  participantCount: number;
  /** Participants with at least one blank tracked field. */
  incompleteCount: number;
  /** Participants with no shifts at all in the scope. */
  noShiftCount: number;
}

interface TravelDates {
  arrivalDate: string | null;
  departureDate: string | null;
}

const DATE_FIELDS = new Set<string>(["arrivalDate", "departureDate"]);

/**
 * `shiftScopeWhere` keys the event path on `shifts.event_id` alone; the `year` its type requires
 * is not read there, so the event path passes 0 rather than inventing a year.
 */
function scopedShifts(scope: ParticipationScope): SQL {
  return "eventId" in scope
    ? shiftScopeWhere({ year: 0, eventId: scope.eventId })
    : shiftScopeWhere({ year: scope.year });
}

/**
 * Event path: the signup must belong to the event, or predate signup tagging (NULL), the same
 * rule `member/shifts` applies. The shift join already limits it to the event's shifts.
 */
function scopedSignups(scope: ParticipationScope): SQL | undefined {
  return "eventId" in scope ? or(eq(shiftSignups.eventId, scope.eventId), isNull(shiftSignups.eventId)) : undefined;
}

/**
 * Travel dates per member, and who participates. Event path: member-visible participations in the
 * event; everyone else is a non-participant. Annual path: the year's camp-year rows, and every
 * member counts as participating.
 */
async function readTravel(
  orgId: string,
  profileIds: string[],
  scope: ParticipationScope,
): Promise<{ travel: Map<string, TravelDates>; participants: Set<string> | null }> {
  if ("eventId" in scope) {
    const rows = await dbAdmin
      .select({
        profileId: eventParticipations.profileId,
        arrivalDate: eventParticipations.arrivalDate,
        departureDate: eventParticipations.departureDate,
      })
      .from(eventParticipations)
      .where(
        and(
          eq(eventParticipations.orgId, orgId),
          eq(eventParticipations.eventId, scope.eventId),
          inArray(eventParticipations.profileId, profileIds),
          inArray(eventParticipations.status, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
        ),
      );
    return {
      travel: new Map(rows.map((r) => [r.profileId, r])),
      participants: new Set(rows.map((r) => r.profileId)),
    };
  }
  const rows = await dbAdmin
    .select({
      profileId: memberCampYears.userId,
      arrivalDate: memberCampYears.arrivalDate,
      departureDate: memberCampYears.departureDate,
    })
    .from(memberCampYears)
    .where(
      and(
        eq(memberCampYears.orgId, orgId),
        eq(memberCampYears.year, scope.year),
        inArray(memberCampYears.userId, profileIds),
      ),
    );
  return { travel: new Map(rows.map((r) => [r.profileId, r])), participants: null };
}

/**
 * The leader's group for one resolved scope (ADR-132): an event, or a legacy year. The caller
 * resolves the scope; this never picks a year itself.
 */
export async function getGroupDashboard(
  groupId: string,
  orgId: string,
  scope: ParticipationScope,
): Promise<GroupDashboard> {
  const memberships = await dbAdmin
    .select({
      profileId: memberGroupMembers.profileId,
      membershipStatus: memberGroupMembers.status,
      role: memberGroupMembers.role,
      name: profiles.name,
      firstName: profiles.firstName,
      lastName: profiles.lastName,
      email: profiles.email,
      phone: profiles.phone,
      emergencyContactName: profiles.emergencyContactName,
      emergencyContactPhone: profiles.emergencyContactPhone,
      tshirtSize: profiles.tshirtSize,
      invitedAt: profiles.invitedAt,
      supabaseUserId: profiles.supabaseUserId,
    })
    .from(memberGroupMembers)
    .innerJoin(profiles, and(eq(profiles.id, memberGroupMembers.profileId), eq(profiles.orgId, orgId)))
    .where(
      and(
        eq(memberGroupMembers.groupId, groupId),
        eq(memberGroupMembers.orgId, orgId),
        eq(memberGroupMembers.status, "active"),
      ),
    );

  if (memberships.length === 0) return { members: [], participantCount: 0, incompleteCount: 0, noShiftCount: 0 };

  const profileIds = memberships.map((m) => m.profileId);
  const { travel, participants } = await readTravel(orgId, profileIds, scope);

  // Canceled and waitlisted signups do not count as coverage — same rule the signup guard
  // applies when checking capacity.
  const signupRows = await dbAdmin
    .select({ userId: shiftSignups.userId })
    .from(shiftSignups)
    .innerJoin(shifts, and(eq(shifts.id, shiftSignups.shiftId), eq(shifts.orgId, orgId), scopedShifts(scope)))
    .where(
      and(
        eq(shiftSignups.orgId, orgId),
        inArray(shiftSignups.userId, profileIds),
        scopedSignups(scope),
        isNull(shiftSignups.canceledAt),
        isNull(shiftSignups.waitlistedAt),
      ),
    );
  const shiftCountByUser = new Map<string, number>();
  for (const row of signupRows) {
    shiftCountByUser.set(row.userId, (shiftCountByUser.get(row.userId) ?? 0) + 1);
  }

  const members: GroupMemberDashboardRow[] = memberships.map((m) => {
    const dates = travel.get(m.profileId);
    const participating = participants ? participants.has(m.profileId) : true;
    const values: Record<(typeof LEADER_TRACKED_FIELDS)[number], string | null> = {
      phone: m.phone,
      emergencyContactName: m.emergencyContactName,
      emergencyContactPhone: m.emergencyContactPhone,
      tshirtSize: m.tshirtSize,
      arrivalDate: dates?.arrivalDate ?? null,
      departureDate: dates?.departureDate ?? null,
    };
    // `""` is not nullish, so a blanked field would pass a `?? ` check — test emptiness.
    // A non-participant has no dates to chase for this event.
    const missingFields = LEADER_TRACKED_FIELDS.filter(
      (f) => !values[f]?.trim() && (participating || !DATE_FIELDS.has(f)),
    );

    return {
      profileId: m.profileId,
      name: m.name?.trim() || `${m.firstName ?? ""} ${m.lastName ?? ""}`.trim() || (m.email ?? "Unnamed member"),
      email: m.email,
      membershipStatus: m.membershipStatus,
      role: m.role,
      accountState: m.supabaseUserId ? "active" : m.invitedAt ? "invited" : "no_account",
      participating,
      arrivalDate: values.arrivalDate,
      departureDate: values.departureDate,
      missingFields: [...missingFields],
      shiftCount: shiftCountByUser.get(m.profileId) ?? 0,
    };
  });

  const participating = members.filter((m) => m.participating);
  return {
    members,
    participantCount: participating.length,
    incompleteCount: participating.filter((m) => m.missingFields.length > 0).length,
    noShiftCount: participating.filter((m) => m.shiftCount === 0).length,
  };
}

/** One shift a leader may sign a group member up for. Matches the portal form's option shape. */
export interface GroupOpenShift {
  id: string;
  label: string;
  /** Null when the shift has no slot limit. */
  slotsLeft: number | null;
}

/**
 * Published, not-yet-started shifts in the scope that still have room.
 *
 * This drives the leader's picker only — it is an affordance, not a guard. The server
 * re-checks capacity under a row lock, plus the target's attendance window, active
 * status and duplicates, so a stale list can never produce an over-capacity signup.
 *
 * `timeZone` decides "today": the event's timezone on the event path, `SHIFT_TIMEZONE` on the
 * annual path. The caller passes it, so the picker and the signup guard agree on the date.
 */
export async function listOpenShifts(
  orgId: string,
  scope: ParticipationScope,
  timeZone: string,
): Promise<GroupOpenShift[]> {
  const today = new Date().toLocaleDateString("sv-SE", { timeZone });

  const rows = await dbAdmin
    .select({
      id: shifts.id,
      shiftDate: shifts.shiftDate,
      startTime: shifts.startTime,
      maxSlots: shifts.maxSlots,
      typeName: shiftTypes.name,
    })
    .from(shifts)
    .leftJoin(shiftTypes, and(eq(shiftTypes.id, shifts.shiftTypeId), eq(shiftTypes.orgId, orgId)))
    .where(
      and(eq(shifts.orgId, orgId), scopedShifts(scope), eq(shifts.isPublished, true), gte(shifts.shiftDate, today)),
    )
    .orderBy(shifts.shiftDate, shifts.startTime);
  if (rows.length === 0) return [];

  // Canceled and waitlisted signups do not occupy a slot — same rule the guard applies.
  const taken = await dbAdmin
    .select({ shiftId: shiftSignups.shiftId, taken: count(shiftSignups.id) })
    .from(shiftSignups)
    .where(
      and(
        eq(shiftSignups.orgId, orgId),
        inArray(
          shiftSignups.shiftId,
          rows.map((r) => r.id),
        ),
        scopedSignups(scope),
        isNull(shiftSignups.canceledAt),
        isNull(shiftSignups.waitlistedAt),
      ),
    )
    .groupBy(shiftSignups.shiftId);
  const takenByShift = new Map(taken.map((t) => [t.shiftId, Number(t.taken)]));

  return rows
    .map((r) => {
      const slotsLeft = r.maxSlots == null ? null : r.maxSlots - (takenByShift.get(r.id) ?? 0);
      return {
        id: r.id,
        label: `${r.shiftDate}${r.startTime ? ` ${r.startTime.slice(0, 5)}` : ""} — ${r.typeName ?? "Shift"}`,
        slotsLeft,
      };
    })
    .filter((s) => s.slotsLeft === null || s.slotsLeft > 0);
}

export { LEADER_TRACKED_FIELDS };
