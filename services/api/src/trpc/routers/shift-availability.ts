import {
  campYears as campYearsTable,
  memberCampYears,
  organizations,
  profiles,
  shelterAssignments,
  shelters,
  shiftSignups,
  shifts,
  shiftTypes,
} from "@playa-os/db/schema";
import { getMemberShiftQuotaStatus } from "@playa-os/portal-data/shifts/utils";
import { validateShiftAssignment } from "@playa-os/shared/shifts";
import { and, eq, inArray, not } from "drizzle-orm";
import { z } from "zod";

import type { TRPCContext } from "../context";
import { adminProcedure } from "../trpc";

/**
 * Resolve the org's active camp year, falling back to the current calendar year
 * when no camp year is marked active. Mirrors `getActiveCampYear` in
 * member-features.ts. The schema import is aliased to `campYearsTable` so it
 * doesn't shadow the local `campYears` result-row variables in the procedures.
 */
async function getActiveCampYear(db: TRPCContext["dbAdmin"], orgId: string): Promise<number> {
  const active = await db.query.campYears.findFirst({
    columns: { year: true },
    where: and(eq(campYearsTable.orgId, orgId), eq(campYearsTable.status, "active")),
  });
  return active?.year ?? new Date().getFullYear();
}

/**
 * Shift availability + roster query procedures, extracted from the shifts router
 * (PLA-916) so it stays a thin composer. These are spread into shiftsRouter
 * unchanged, so every procedure name/path is identical to before.
 */
export const shiftAvailabilityProcedures = {
  /** Port from src/app/(app)/(portal)/admin/shifts/actions.ts — getAvailableMembersForShift */
  getAvailableMembersForShift: adminProcedure
    .input(z.object({ shiftDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "shiftDate must be in YYYY-MM-DD format") }))
    .query(async ({ input, ctx }) => {
      // Derive the year from the shift date, not the server clock — the two
      // desync off-season (project convention).
      const currentYear = Number(input.shiftDate.slice(0, 4));

      // Get all active members with dietary restrictions and shift capabilities
      const members = await ctx.dbAdmin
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
            eq(profiles.orgId, ctx.orgId),
            eq(profiles.status, "active"),
            inArray(profiles.role, ["member", "admin", "super_admin"]),
          ),
        );

      // Fetch travel dates from member_camp_years for the current year
      const memberIds = members.map((m) => m.id);
      const campYears =
        memberIds.length > 0
          ? await ctx.dbAdmin
              .select({
                userId: memberCampYears.userId,
                arrivalDate: memberCampYears.arrivalDate,
                departureDate: memberCampYears.departureDate,
              })
              .from(memberCampYears)
              .where(
                and(
                  eq(memberCampYears.year, currentYear),
                  eq(memberCampYears.orgId, ctx.orgId),
                  inArray(memberCampYears.userId, memberIds),
                ),
              )
          : [];

      const campYearMap = new Map(
        campYears.map((cy) => [cy.userId, { arrival_date: cy.arrivalDate, departure_date: cy.departureDate }]),
      );

      // Filter members who are present on the shift date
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
          const validation = validateShiftAssignment(input.shiftDate, {
            arrival_date: member.arrival_date,
            departure_date: member.departure_date,
          });
          return validation.valid;
        });

      return { members: availableMembers };
    }),

  /** Port from src/app/(app)/(portal)/admin/shifts/actions.ts — getAvailableSheltersForShift */
  getAvailableSheltersForShift: adminProcedure
    .input(z.object({ shiftDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "shiftDate must be in YYYY-MM-DD format") }))
    .query(async ({ input, ctx }) => {
      // Derive the year from the shift date, not the server clock (matches the
      // sibling getAvailableMembersForShift).
      const year = Number(input.shiftDate.slice(0, 4));

      // Get shelters with occupants for the current year
      const shelterRows = await ctx.dbAdmin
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
          and(eq(shelterAssignments.shelterId, shelters.id), eq(shelterAssignments.orgId, ctx.orgId)),
        )
        .leftJoin(profiles, and(eq(profiles.id, shelterAssignments.userId), eq(profiles.orgId, ctx.orgId)))
        .where(and(eq(shelters.year, year), eq(shelters.orgId, ctx.orgId)))
        .orderBy(shelters.name);

      // Collect all user IDs from shelter assignments to fetch travel dates
      const allUserIds: string[] = [];
      for (const row of shelterRows) {
        if (row.assignmentUserId) allUserIds.push(row.assignmentUserId);
      }

      // Fetch travel dates from member_camp_years for all occupants
      const campYears =
        allUserIds.length > 0
          ? await ctx.dbAdmin
              .select({
                userId: memberCampYears.userId,
                arrivalDate: memberCampYears.arrivalDate,
                departureDate: memberCampYears.departureDate,
              })
              .from(memberCampYears)
              .where(
                and(
                  eq(memberCampYears.year, year),
                  eq(memberCampYears.orgId, ctx.orgId),
                  inArray(memberCampYears.userId, allUserIds),
                ),
              )
          : [];

      const campYearMap = new Map(
        campYears.map((cy) => [cy.userId, { arrival_date: cy.arrivalDate, departure_date: cy.departureDate }]),
      );

      // Group rows by shelter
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
        const validation = validateShiftAssignment(input.shiftDate, {
          arrival_date: dates?.arrival_date ?? null,
          departure_date: dates?.departure_date ?? null,
        });

        entry.members.push({
          id: row.profileId,
          name: row.profileName || "Unknown",
          available: validation.valid,
          reason: validation.valid ? undefined : (validation as { valid: false; error: string }).error,
        });
      }

      const result = [...shelterMap.entries()]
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
    }),

  /** Port from src/app/(app)/(portal)/admin/shifts/actions.ts — getUnassignedMembers */
  getUnassignedMembers: adminProcedure.query(async ({ ctx }) => {
    const year = await getActiveCampYear(ctx.dbAdmin, ctx.orgId);

    // Get all member IDs who have confirmed signups this year
    const signupRows = await ctx.dbAdmin
      .select({ userId: shiftSignups.userId })
      .from(shiftSignups)
      .innerJoin(shifts, and(eq(shifts.id, shiftSignups.shiftId), eq(shifts.orgId, ctx.orgId)))
      .where(and(eq(shiftSignups.status, "confirmed"), eq(shifts.year, year), eq(shiftSignups.orgId, ctx.orgId)));

    const assignedUserIds = new Set(signupRows.map((s) => s.userId));

    // Get all active members
    const members = await ctx.dbAdmin
      .select({
        id: profiles.id,
        name: profiles.name,
        dietaryRestrictions: profiles.dietaryRestrictions,
        shiftCapabilities: profiles.shiftCapabilities,
      })
      .from(profiles)
      .where(
        and(
          eq(profiles.orgId, ctx.orgId),
          eq(profiles.status, "active"),
          inArray(profiles.role, ["member", "admin", "super_admin"]),
        ),
      );

    // Fetch travel dates from member_camp_years for the current year
    const memberIds = members.map((m) => m.id);
    const campYears =
      memberIds.length > 0
        ? await ctx.dbAdmin
            .select({
              userId: memberCampYears.userId,
              arrivalDate: memberCampYears.arrivalDate,
              departureDate: memberCampYears.departureDate,
            })
            .from(memberCampYears)
            .where(
              and(
                eq(memberCampYears.year, year),
                eq(memberCampYears.orgId, ctx.orgId),
                inArray(memberCampYears.userId, memberIds),
              ),
            )
        : [];

    const campYearMap = new Map(
      campYears.map((cy) => [cy.userId, { arrival_date: cy.arrivalDate, departure_date: cy.departureDate }]),
    );

    // Filter to only unassigned members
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
  }),

  /** Port from src/app/(app)/(portal)/admin/shifts/actions.ts — getShelterMatesForShift */
  getShelterMatesForShift: adminProcedure.input(z.object({ shiftId: z.string() })).query(async ({ input, ctx }) => {
    // Get users already signed up for this shift
    const existingSignups = await ctx.dbAdmin
      .select({ userId: shiftSignups.userId })
      .from(shiftSignups)
      .where(
        and(
          eq(shiftSignups.shiftId, input.shiftId),
          eq(shiftSignups.orgId, ctx.orgId),
          inArray(shiftSignups.status, ["signed_up", "confirmed"]),
        ),
      );

    if (existingSignups.length === 0) {
      return { shelterMates: [], signedUpUserIds: [] };
    }

    const signedUpUserIds = existingSignups.map((s) => s.userId);

    // Get shelters for signed-up users
    const signedUpShelters = await ctx.dbAdmin
      .select({ shelterId: shelterAssignments.shelterId })
      .from(shelterAssignments)
      .where(and(eq(shelterAssignments.orgId, ctx.orgId), inArray(shelterAssignments.userId, signedUpUserIds)));

    if (signedUpShelters.length === 0) {
      return { shelterMates: [], signedUpUserIds };
    }

    const shelterIds = [...new Set(signedUpShelters.map((s) => s.shelterId))];

    // Get all other members in those same shelters
    const shelterMateRows = await ctx.dbAdmin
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
      .innerJoin(shelters, and(eq(shelters.id, shelterAssignments.shelterId), eq(shelters.orgId, ctx.orgId)))
      .innerJoin(profiles, and(eq(profiles.id, shelterAssignments.userId), eq(profiles.orgId, ctx.orgId)))
      .where(
        and(
          eq(shelterAssignments.orgId, ctx.orgId),
          inArray(shelterAssignments.shelterId, shelterIds),
          not(inArray(shelterAssignments.userId, signedUpUserIds)),
        ),
      );

    const result: Array<{
      user_id: string;
      profile: { id: string; name: string; email: string | null; status: string } | null;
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

    return { shelterMates: result, signedUpUserIds };
  }),

  /** Port from src/app/(app)/(portal)/admin/shifts/actions.ts — fetchRosterWithQuotas */
  fetchRosterWithQuotas: adminProcedure.query(async ({ ctx }) => {
    const year = await getActiveCampYear(ctx.dbAdmin, ctx.orgId);

    // Fetch active members
    const members = await ctx.dbAdmin
      .select({
        id: profiles.id,
        name: profiles.name,
      })
      .from(profiles)
      .where(
        and(
          eq(profiles.orgId, ctx.orgId),
          eq(profiles.status, "active"),
          inArray(profiles.role, ["member", "admin", "super_admin"]),
        ),
      );

    const memberIds = members.map((m) => m.id);
    if (memberIds.length === 0) return { roster: [] };

    // Fetch shelter assignments for members
    const shelterAssignmentRows = await ctx.dbAdmin
      .select({
        userId: shelterAssignments.userId,
        shelterId: shelters.id,
        shelterName: shelters.name,
      })
      .from(shelterAssignments)
      .innerJoin(shelters, and(eq(shelters.id, shelterAssignments.shelterId), eq(shelters.orgId, ctx.orgId)))
      .where(and(eq(shelterAssignments.orgId, ctx.orgId), inArray(shelterAssignments.userId, memberIds)));

    const memberShelterMap = new Map(
      shelterAssignmentRows.map((sa) => [sa.userId, { shelterId: sa.shelterId, shelterName: sa.shelterName }]),
    );

    // Fetch confirmed shift signups for this year with shift type info
    const signupRows = await ctx.dbAdmin
      .select({
        userId: shiftSignups.userId,
        status: shiftSignups.status,
        shiftYear: shifts.year,
        shiftTypeName: shiftTypes.name,
      })
      .from(shiftSignups)
      .innerJoin(shifts, and(eq(shifts.id, shiftSignups.shiftId), eq(shifts.orgId, ctx.orgId)))
      .innerJoin(shiftTypes, and(eq(shiftTypes.id, shifts.shiftTypeId), eq(shiftTypes.orgId, ctx.orgId)))
      .where(
        and(
          eq(shiftSignups.orgId, ctx.orgId),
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
    const campYears = await ctx.dbAdmin
      .select({
        userId: memberCampYears.userId,
        arrivalDate: memberCampYears.arrivalDate,
        departureDate: memberCampYears.departureDate,
      })
      .from(memberCampYears)
      .where(
        and(
          eq(memberCampYears.year, year),
          eq(memberCampYears.orgId, ctx.orgId),
          inArray(memberCampYears.userId, memberIds),
        ),
      );

    const campYearMap = new Map(
      campYears.map((cy) => [cy.userId, { arrival_date: cy.arrivalDate, departure_date: cy.departureDate }]),
    );

    const org = await ctx.dbAdmin.query.organizations.findFirst({
      where: eq(organizations.id, ctx.orgId),
      columns: { minMemberShifts: true },
    });
    const minRequired = org?.minMemberShifts ?? 0;

    // Build shelter -> member hierarchy
    const shelterGroupMap = new Map<
      string | null,
      {
        shelterName: string | null;
        members: Array<{
          id: string;
          name: string;
          arrival_date: string | null;
          departure_date: string | null;
          quota: ReturnType<typeof getMemberShiftQuotaStatus>;
        }>;
      }
    >();

    for (const member of members) {
      const shelterInfo = memberShelterMap.get(member.id);
      const shelterId = shelterInfo?.shelterId ?? null;
      const shelterName = shelterInfo?.shelterName ?? null;

      const yearSignups = (memberSignupsMap.get(member.id) || []).map((s) => ({
        shift_type_name: s.shift_type_name,
        status: "confirmed",
      }));

      const quota = getMemberShiftQuotaStatus(yearSignups, minRequired);
      const dates = campYearMap.get(member.id);

      const rosterMember = {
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
    const roster = [...shelterGroupMap.entries()]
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
  }),
};
