import { dbAdmin } from "@playa-os/db/client";
import {
  applications,
  duesSummary,
  importantDates,
  memberCampYears,
  memberDuesStatus,
  profiles,
  shelterAssignments,
  shelters,
  shifts,
} from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, asc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";

import { getCampSettingsMap } from "@/app/member/dashboard/queries/camp-settings";
import { DashboardHub } from "@/components/dashboard/dashboard-hub";

import {
  currentDateInTz,
  DEFAULT_CAMP_TZ,
  resolveTimeZone,
  summarizeNotPastImportantDates,
} from "../../important-dates/important-dates-helpers";

export async function DashboardStats() {
  try {
    const { orgId } = await requireOrgContext();
    const year = await getActiveCampYear(orgId);
    const settings = await getCampSettingsMap(orgId);
    const campTz = resolveTimeZone(settings.timezone, DEFAULT_CAMP_TZ);
    const today = currentDateInTz(campTz);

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
        .select({ count: sql<number>`count(*)` })
        .from(profiles)
        .where(and(eq(profiles.orgId, orgId), eq(profiles.status, "active"), eq(profiles.role, "member")))
        .then((rows) => rows[0]),
      dbAdmin
        .select({ count: sql<number>`count(*)` })
        .from(profiles)
        .where(
          and(
            eq(profiles.orgId, orgId),
            eq(profiles.status, "active"),
            inArray(profiles.role, ["admin", "super_admin"]),
          ),
        )
        .then((rows) => rows[0]),
      dbAdmin
        .select({ count: sql<number>`count(*)` })
        .from(applications)
        .where(and(eq(applications.orgId, orgId), eq(applications.status, "pending"), eq(applications.year, year)))
        .then((rows) => rows[0]),
      dbAdmin
        .select({ totalCollected: duesSummary.totalCollected })
        .from(duesSummary)
        .where(and(eq(duesSummary.year, year), eq(duesSummary.orgId, orgId))),
      dbAdmin
        .select({ count: sql<number>`count(*)` })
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
        .select({ count: sql<number>`count(*)` })
        .from(shifts)
        .where(and(eq(shifts.orgId, orgId), eq(shifts.year, year), gte(shifts.shiftDate, today)))
        .then((rows) => rows[0]),
      dbAdmin
        .select({ count: sql<number>`count(*)` })
        .from(shelters)
        .where(and(eq(shelters.orgId, orgId), eq(shelters.year, year)))
        .then((rows) => rows[0]),
      dbAdmin
        .select({ count: sql<number>`count(*)` })
        .from(shelterAssignments)
        .innerJoin(shelters, eq(shelterAssignments.shelterId, shelters.id))
        .where(
          and(eq(shelterAssignments.orgId, orgId), eq(shelterAssignments.status, "confirmed"), eq(shelters.year, year)),
        )
        .then((rows) => rows[0]),
      dbAdmin
        .select({ count: sql<number>`count(*)` })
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
        .select({ count: sql<number>`count(*)` })
        .from(memberCampYears)
        .where(
          and(eq(memberCampYears.orgId, orgId), eq(memberCampYears.year, year), eq(memberCampYears.isBuildWeek, true)),
        )
        .then((rows) => rows[0]),
      dbAdmin
        .select({ count: sql<number>`count(*)` })
        .from(memberCampYears)
        .where(
          and(eq(memberCampYears.orgId, orgId), eq(memberCampYears.year, year), eq(memberCampYears.isStrike, true)),
        )
        .then((rows) => rows[0]),
      dbAdmin
        .select({ title: importantDates.title, date: importantDates.date, endDate: importantDates.endDate })
        .from(importantDates)
        .where(
          and(
            eq(importantDates.orgId, orgId),
            eq(importantDates.year, year),
            or(eq(importantDates.isVisible, true), isNull(importantDates.isVisible)),
          ),
        )
        .orderBy(asc(importantDates.date)),
    ]);

    const memberCount = Number(memberCountRow?.count ?? 0);
    const adminCount = Number(adminCountRow?.count ?? 0);
    const totalHeadcount = memberCount + adminCount;
    const pendingApplications = Number(pendingAppsRow?.count ?? 0);
    const totalCollected = duesSummaryRows.reduce((sum, s) => sum + Number(s.totalCollected ?? 0), 0);
    const unpaidMembers = Number(unpaidRows?.count ?? 0);

    const upcomingShifts = Number(upcomingShiftsRow?.count ?? 0);
    const totalShelters = Number(totalSheltersRow?.count ?? 0);
    const assignedShelters = Number(assignedSheltersRow?.count ?? 0);
    const availableShelters = Math.max(0, totalShelters - assignedShelters);
    const openInvites = Number(openInvitesRow?.count ?? 0);

    const confirmedBuildWeek = Number(buildWeekRow?.count ?? 0);
    const strikeCrewCount = Number(strikeCrewRow?.count ?? 0);
    const { count: nextUpCount, nextTitle: nextUpTitle } = summarizeNotPastImportantDates(importantDateRows, today);

    return (
      <DashboardHub
        stats={{
          totalHeadcount,
          memberCount,
          adminCount,
          pendingApplications,
          totalCollected,
          unpaidMembers,
          upcomingShifts,
          availableShelters,
          openInvites,
          confirmedBuildWeek,
          strikeCrewCount,
          nextUpCount,
          nextUpTitle,
        }}
      />
    );
  } catch (error) {
    if (error instanceof Error && error.constructor.name === "AuthError") throw error;
    logError(error, { action: "dashboard.admin.stats" });
    return (
      <div className="rounded-lg border border-error/20 bg-error/5 p-4 text-error text-sm">
        Unable to load dashboard data. Please refresh the page.
      </div>
    );
  }
}
