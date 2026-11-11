import { and, asc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";

import { dbAdmin } from "../client";
import { applications } from "../schema/applications";
import { importantDates, memberCampYears } from "../schema/camp-years";
import { profiles } from "../schema/profiles";
import { shelterAssignments, shelters } from "../schema/shelters";
import { shifts } from "../schema/shifts";
import { duesSummary, memberDuesStatus } from "../schema/views";
import { annualRows } from "./annual-rows";

export interface DashboardMetrics {
  year: number;
  asOf: string;
  totalHeadcount: number;
  memberCount: number;
  adminCount: number;
  pendingApplications: number;
  totalCollected: number;
  unpaidMembers: number;
  upcomingShifts: number;
  availableShelters: number;
  openInvites: number;
  confirmedBuildWeek: number;
  strikeCrewCount: number;
  nextUpCount: number;
  nextUpTitle: string | null;
}

/**
 * Admin dashboard hub rollup. `asOf` is a YYYY-MM-DD cutoff for "upcoming"
 * shifts and "not past" important dates — callers pass a camp-local date;
 * the helper does not consult the server clock for the camp year.
 */
export async function getDashboardMetrics(orgId: string, year: number, asOf: string): Promise<DashboardMetrics> {
  const [
    memberCountRow,
    adminCountRow,
    pendingAppsRow,
    duesSummaryRows,
    unpaidRows,
    upcomingShiftsRow,
    totalSheltersRow,
    assignedSheltersRow,
    openInvitesRow,
    buildWeekRow,
    strikeCrewRow,
    importantDateRows,
  ] = await Promise.all([
    dbAdmin
      .select({ count: sql<number>`count(*)::int` })
      .from(profiles)
      .where(and(eq(profiles.orgId, orgId), eq(profiles.status, "active"), eq(profiles.role, "member")))
      .then((rows) => rows[0]),
    dbAdmin
      .select({ count: sql<number>`count(*)::int` })
      .from(profiles)
      .where(
        and(eq(profiles.orgId, orgId), eq(profiles.status, "active"), inArray(profiles.role, ["admin", "super_admin"])),
      )
      .then((rows) => rows[0]),
    dbAdmin
      .select({ count: sql<number>`count(*)::int` })
      .from(applications)
      .where(and(eq(applications.orgId, orgId), eq(applications.status, "pending"), annualRows(applications, year)))
      .then((rows) => rows[0]),
    dbAdmin
      .select({ totalCollected: duesSummary.totalCollected })
      .from(duesSummary)
      .where(and(eq(duesSummary.year, year), eq(duesSummary.orgId, orgId))),
    dbAdmin
      .select({ count: sql<number>`count(*)::int` })
      .from(memberDuesStatus)
      .where(
        and(
          eq(memberDuesStatus.hasPaidBaseDues, false),
          eq(memberDuesStatus.orgId, orgId),
          eq(memberDuesStatus.year, year),
        ),
      )
      .then((rows) => rows[0]),
    dbAdmin
      .select({ count: sql<number>`count(*)::int` })
      .from(shifts)
      .where(and(eq(shifts.orgId, orgId), annualRows(shifts, year), gte(shifts.shiftDate, asOf)))
      .then((rows) => rows[0]),
    dbAdmin
      .select({ count: sql<number>`count(*)::int` })
      .from(shelters)
      .where(and(eq(shelters.orgId, orgId), annualRows(shelters, year)))
      .then((rows) => rows[0]),
    dbAdmin
      .select({ count: sql<number>`count(*)::int` })
      .from(shelterAssignments)
      .innerJoin(shelters, and(eq(shelterAssignments.shelterId, shelters.id), eq(shelters.orgId, orgId)))
      .where(
        and(
          eq(shelterAssignments.orgId, orgId),
          eq(shelterAssignments.status, "confirmed"),
          annualRows(shelters, year),
        ),
      )
      .then((rows) => rows[0]),
    dbAdmin
      .select({ count: sql<number>`count(*)::int` })
      .from(profiles)
      .where(
        and(
          eq(profiles.orgId, orgId),
          isNull(profiles.invitedAt),
          inArray(profiles.status, ["active", "approved", "registered"]),
        ),
      )
      .then((rows) => rows[0]),
    dbAdmin
      .select({ count: sql<number>`count(*)::int` })
      .from(memberCampYears)
      .where(
        and(eq(memberCampYears.orgId, orgId), eq(memberCampYears.year, year), eq(memberCampYears.isBuildWeek, true)),
      )
      .then((rows) => rows[0]),
    dbAdmin
      .select({ count: sql<number>`count(*)::int` })
      .from(memberCampYears)
      .where(and(eq(memberCampYears.orgId, orgId), eq(memberCampYears.year, year), eq(memberCampYears.isStrike, true)))
      .then((rows) => rows[0]),
    dbAdmin
      .select({ title: importantDates.title, date: importantDates.date, endDate: importantDates.endDate })
      .from(importantDates)
      .where(
        and(
          eq(importantDates.orgId, orgId),
          annualRows(importantDates, year),
          or(eq(importantDates.isVisible, true), isNull(importantDates.isVisible)),
        ),
      )
      .orderBy(asc(importantDates.date)),
  ]);

  const memberCount = memberCountRow?.count ?? 0;
  const adminCount = adminCountRow?.count ?? 0;
  const totalShelters = totalSheltersRow?.count ?? 0;
  const assignedShelters = assignedSheltersRow?.count ?? 0;
  const upcoming = importantDateRows.filter((row) => (row.endDate ?? row.date) >= asOf);

  return {
    year,
    asOf,
    totalHeadcount: memberCount + adminCount,
    memberCount,
    adminCount,
    pendingApplications: pendingAppsRow?.count ?? 0,
    totalCollected: duesSummaryRows.reduce((sum, s) => sum + Number(s.totalCollected ?? 0), 0),
    unpaidMembers: unpaidRows?.count ?? 0,
    upcomingShifts: upcomingShiftsRow?.count ?? 0,
    availableShelters: Math.max(0, totalShelters - assignedShelters),
    openInvites: openInvitesRow?.count ?? 0,
    confirmedBuildWeek: buildWeekRow?.count ?? 0,
    strikeCrewCount: strikeCrewRow?.count ?? 0,
    nextUpCount: upcoming.length,
    nextUpTitle: upcoming[0]?.title ?? null,
  };
}

/**
 * Build/strike availability report (PLA-1343): members who flagged build-week or
 * strike for a year, with their profile name/email and the matching current-year
 * application's build/strike answers.
 */
export interface BuildStrikeReportRow {
  userId: string;
  name: string | null;
  email: string | null;
  isBuildWeek: boolean | null;
  isStrike: boolean | null;
  buildArrivalDate: string | null;
  departureDate: string | null;
  appBuildArrival: string | null;
  appBuildSkills: string | null;
  appStrikeDeparture: string | null;
  appStrikeHelp: string | null;
}

export async function getBuildStrikeReport(orgId: string, year: number): Promise<BuildStrikeReportRow[]> {
  const campYearRows = await dbAdmin
    .select({
      userId: memberCampYears.userId,
      isBuildWeek: memberCampYears.isBuildWeek,
      isStrike: memberCampYears.isStrike,
      buildArrivalDate: memberCampYears.buildArrivalDate,
      departureDate: memberCampYears.departureDate,
      name: profiles.name,
      email: profiles.email,
    })
    .from(memberCampYears)
    .innerJoin(profiles, and(eq(memberCampYears.userId, profiles.id), eq(profiles.orgId, orgId)))
    .where(
      and(
        eq(memberCampYears.orgId, orgId),
        eq(memberCampYears.year, year),
        or(eq(memberCampYears.isBuildWeek, true), eq(memberCampYears.isStrike, true)),
      ),
    )
    .orderBy(asc(profiles.name));

  const userIds = campYearRows.map((row) => row.userId);
  if (userIds.length === 0) return [];

  const appRows = await dbAdmin
    .select({
      userId: applications.userId,
      buildArrival: applications.buildArrival,
      buildSkills: applications.buildSkills,
      strikeDeparture: applications.strikeDeparture,
      strikeHelp: applications.strikeHelp,
    })
    .from(applications)
    .where(and(eq(applications.orgId, orgId), annualRows(applications, year), inArray(applications.userId, userIds)));

  const appByUser = new Map(appRows.map((row) => [row.userId, row]));
  return campYearRows.map((row) => {
    const app = appByUser.get(row.userId);
    return {
      ...row,
      appBuildArrival: app?.buildArrival ?? null,
      appBuildSkills: app?.buildSkills ?? null,
      appStrikeDeparture: app?.strikeDeparture ?? null,
      appStrikeHelp: app?.strikeHelp ?? null,
    };
  });
}
