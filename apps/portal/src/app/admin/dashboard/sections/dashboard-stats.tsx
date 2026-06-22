import { db } from "@playa-os/db/client";
import {
  applications,
  buildWeekHeadcount,
  duesSummary,
  importantDates,
  memberDuesStatus,
  profiles,
  shelterAssignments,
  shelters,
  shifts,
  strikeCrewHeadcount,
} from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, asc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";

import { DashboardHub } from "@/components/dashboard/dashboard-hub";

export async function DashboardStats() {
  try {
    const { orgId } = await requireOrgContext();
    const activeYear = await getActiveYear(orgId);
    const year = activeYear?.year ?? new Date().getFullYear();

    // YYYY-MM-DD from the server's local calendar date — matches the member Important Dates page.
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    // important_dates rows are keyed by calendar year (matching /admin/settings/dates and the
    // member Important Dates page), independent of the org's active camp year — so the tile count
    // matches the list an admin sees after clicking through.
    const serverYear = now.getFullYear();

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
      nextUpRows,
    ] = await Promise.all([
      db
        .select({ count: sql<number>`count(*)` })
        .from(profiles)
        .where(and(eq(profiles.orgId, orgId), eq(profiles.status, "active"), eq(profiles.role, "member")))
        .then((rows) => rows[0]),
      db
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
      db
        .select({ count: sql<number>`count(*)` })
        .from(applications)
        .where(and(eq(applications.orgId, orgId), eq(applications.status, "pending"), eq(applications.year, year)))
        .then((rows) => rows[0]),
      db
        .select({ totalCollected: duesSummary.totalCollected })
        .from(duesSummary)
        .where(and(eq(duesSummary.year, year), eq(duesSummary.orgId, orgId))),
      db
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
      db
        .select({ count: sql<number>`count(*)` })
        .from(shifts)
        .where(
          and(
            eq(shifts.orgId, orgId),
            eq(shifts.year, year),
            gte(shifts.shiftDate, new Date().toISOString().split("T")[0]),
          ),
        )
        .then((rows) => rows[0]),
      db
        .select({ count: sql<number>`count(*)` })
        .from(shelters)
        .where(and(eq(shelters.orgId, orgId), eq(shelters.year, year)))
        .then((rows) => rows[0]),
      db
        .select({ count: sql<number>`count(*)` })
        .from(shelterAssignments)
        .innerJoin(shelters, eq(shelterAssignments.shelterId, shelters.id))
        .where(
          and(eq(shelterAssignments.orgId, orgId), eq(shelterAssignments.status, "confirmed"), eq(shelters.year, year)),
        )
        .then((rows) => rows[0]),
      db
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
      db
        .select({ confirmedBuildWeek: buildWeekHeadcount.confirmedBuildWeek })
        .from(buildWeekHeadcount)
        .where(eq(buildWeekHeadcount.orgId, orgId))
        .then((rows) => rows[0]),
      db
        .select({ strikeCrewCount: strikeCrewHeadcount.strikeCrewCount })
        .from(strikeCrewHeadcount)
        .where(eq(strikeCrewHeadcount.orgId, orgId))
        .then((rows) => rows[0]),
      db
        .select({ title: importantDates.title })
        .from(importantDates)
        .where(
          and(
            eq(importantDates.orgId, orgId),
            eq(importantDates.year, serverYear),
            or(eq(importantDates.isVisible, true), isNull(importantDates.isVisible)),
            gte(importantDates.date, today),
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

    const confirmedBuildWeek = Number(buildWeekRow?.confirmedBuildWeek ?? 0);
    const strikeCrewCount = Number(strikeCrewRow?.strikeCrewCount ?? 0);
    const nextUpCount = nextUpRows.length;
    const nextUpTitle = nextUpRows[0]?.title ?? null;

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
