import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, memberGroupMembers, profiles, shiftSignups, shifts } from "@playa-os/db/schema";
import { and, eq, inArray, isNull } from "drizzle-orm";

import { getActiveYear } from "./active-year";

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
  /** Which leader-trackable fields are still blank. */
  missingFields: string[];
  /** Signups for the active year. There is no camp-wide shift requirement in the schema,
   *  so this is a COUNT, not a fraction — inventing a denominator would be a lie. */
  shiftCount: number;
}

export interface GroupDashboard {
  members: GroupMemberDashboardRow[];
  /** Members with at least one blank tracked field. */
  incompleteCount: number;
  /** Members with no shifts at all in the active year. */
  noShiftCount: number;
}

export async function getGroupDashboard(groupId: string, orgId: string): Promise<GroupDashboard> {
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

  if (memberships.length === 0) return { members: [], incompleteCount: 0, noShiftCount: 0 };

  const profileIds = memberships.map((m) => m.profileId);
  const activeYear = await getActiveYear(orgId);

  // Travel dates live on member_camp_years, not profiles, and are year-scoped.
  const campYears = activeYear
    ? await dbAdmin
        .select({
          userId: memberCampYears.userId,
          arrivalDate: memberCampYears.arrivalDate,
          departureDate: memberCampYears.departureDate,
        })
        .from(memberCampYears)
        .where(
          and(
            eq(memberCampYears.orgId, orgId),
            eq(memberCampYears.year, activeYear.year),
            inArray(memberCampYears.userId, profileIds),
          ),
        )
    : [];
  const campYearByUser = new Map(campYears.map((c) => [c.userId, c]));

  // Canceled and waitlisted signups do not count as coverage — same rule the signup guard
  // applies when checking capacity.
  const signupRows = activeYear
    ? await dbAdmin
        .select({ userId: shiftSignups.userId })
        .from(shiftSignups)
        .innerJoin(shifts, and(eq(shifts.id, shiftSignups.shiftId), eq(shifts.orgId, orgId)))
        .where(
          and(
            eq(shiftSignups.orgId, orgId),
            eq(shifts.year, activeYear.year),
            inArray(shiftSignups.userId, profileIds),
            isNull(shiftSignups.canceledAt),
            isNull(shiftSignups.waitlistedAt),
          ),
        )
    : [];
  const shiftCountByUser = new Map<string, number>();
  for (const row of signupRows) {
    shiftCountByUser.set(row.userId, (shiftCountByUser.get(row.userId) ?? 0) + 1);
  }

  const members: GroupMemberDashboardRow[] = memberships.map((m) => {
    const cy = campYearByUser.get(m.profileId);
    const values: Record<(typeof LEADER_TRACKED_FIELDS)[number], string | null> = {
      phone: m.phone,
      emergencyContactName: m.emergencyContactName,
      emergencyContactPhone: m.emergencyContactPhone,
      tshirtSize: m.tshirtSize,
      arrivalDate: cy?.arrivalDate ?? null,
      departureDate: cy?.departureDate ?? null,
    };
    // `""` is not nullish, so a blanked field would pass a `?? ` check — test emptiness.
    const missingFields = LEADER_TRACKED_FIELDS.filter((f) => !values[f]?.trim());

    return {
      profileId: m.profileId,
      name: m.name?.trim() || `${m.firstName ?? ""} ${m.lastName ?? ""}`.trim() || (m.email ?? "Unnamed member"),
      email: m.email,
      membershipStatus: m.membershipStatus,
      role: m.role,
      accountState: m.supabaseUserId ? "active" : m.invitedAt ? "invited" : "no_account",
      missingFields: [...missingFields],
      shiftCount: shiftCountByUser.get(m.profileId) ?? 0,
    };
  });

  return {
    members,
    incompleteCount: members.filter((m) => m.missingFields.length > 0).length,
    noShiftCount: members.filter((m) => m.shiftCount === 0).length,
  };
}

export { LEADER_TRACKED_FIELDS };
