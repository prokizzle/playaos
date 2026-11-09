import { dbAdmin } from "@playa-os/db/client";
import { applications, importantDates, profiles, shelterAssignments, shelters, shifts } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { applicationScopeCondition } from "@playa-os/portal-data/applications/application-scope";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, asc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";

import { getCampSettingsMap } from "@/app/member/dashboard/queries/camp-settings";
import { DashboardHub } from "@/components/dashboard/dashboard-hub";
import type { RenderableEventScope } from "@/lib/request-event-scope";

import {
  DEFAULT_CAMP_TZ,
  resolveTimeZone,
  summarizeNotPastImportantDates,
} from "../../important-dates/important-dates-helpers";
import { dateScopeCondition } from "../../settings/dates/dates-scope";
import { scopedCrew, scopedDues } from "../dashboard-queries";
import { applicationScope, scopedRows, scopeToday } from "../dashboard-scope";

export async function DashboardStats({ scope }: { scope: RenderableEventScope }) {
  try {
    const { orgId } = await requireOrgContext();
    const settings = await getCampSettingsMap(orgId);
    const today = scopeToday(scope, resolveTimeZone(settings.timezone, DEFAULT_CAMP_TZ));

    const [
      memberCountRow,
      adminCountRow,
      openInvitesRow,
      pendingAppsRow,
      upcomingShiftsRow,
      totalSheltersRow,
      assignedSheltersRow,
      importantDateRows,
      dues,
      crew,
    ] = await Promise.all([
      // Org-wide: members and admins are people of the camp, not of one event.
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
        .from(profiles)
        .where(
          and(
            eq(profiles.orgId, orgId),
            isNull(profiles.invitedAt),
            inArray(profiles.status, ["active", "approved", "registered"]),
          ),
        )
        .then((rows) => rows[0]),
      // Scoped: the selected event's rows, or the annual year's unclaimed rows.
      dbAdmin
        .select({ count: sql<number>`count(*)` })
        .from(applications)
        .where(and(applicationScopeCondition(orgId, applicationScope(scope)), eq(applications.status, "pending")))
        .then((rows) => rows[0]),
      dbAdmin
        .select({ count: sql<number>`count(*)` })
        .from(shifts)
        .where(
          and(eq(shifts.orgId, orgId), scopedRows(scope, shifts.eventId, shifts.year), gte(shifts.shiftDate, today)),
        )
        .then((rows) => rows[0]),
      dbAdmin
        .select({ count: sql<number>`count(*)` })
        .from(shelters)
        .where(and(eq(shelters.orgId, orgId), scopedRows(scope, shelters.eventId, shelters.year)))
        .then((rows) => rows[0]),
      dbAdmin
        .select({ count: sql<number>`count(*)` })
        .from(shelterAssignments)
        .innerJoin(shelters, and(eq(shelterAssignments.shelterId, shelters.id), eq(shelters.orgId, orgId)))
        .where(
          and(
            eq(shelterAssignments.orgId, orgId),
            eq(shelterAssignments.status, "confirmed"),
            scopedRows(scope, shelters.eventId, shelters.year),
          ),
        )
        .then((rows) => rows[0]),
      dbAdmin
        .select({ title: importantDates.title, date: importantDates.date, endDate: importantDates.endDate })
        .from(importantDates)
        .where(
          and(
            eq(importantDates.orgId, orgId),
            dateScopeCondition(orgId, scope),
            or(eq(importantDates.isVisible, true), isNull(importantDates.isVisible)),
          ),
        )
        .orderBy(asc(importantDates.date)),
      scopedDues(orgId, scope),
      scopedCrew(orgId, scope),
    ]);

    const memberCount = Number(memberCountRow?.count ?? 0);
    const adminCount = Number(adminCountRow?.count ?? 0);
    const totalShelters = Number(totalSheltersRow?.count ?? 0);
    const assignedShelters = Number(assignedSheltersRow?.count ?? 0);
    const { count: nextUpCount, nextTitle: nextUpTitle } = summarizeNotPastImportantDates(importantDateRows, today);

    return (
      <DashboardHub
        stats={{
          totalHeadcount: memberCount + adminCount,
          memberCount,
          adminCount,
          attending: scope.kind === "event" ? { count: crew.attending ?? 0, eventName: scope.event.name } : null,
          pendingApplications: Number(pendingAppsRow?.count ?? 0),
          totalCollected: dues.totalCollected,
          unpaidMembers: dues.unpaidMembers,
          upcomingShifts: Number(upcomingShiftsRow?.count ?? 0),
          availableShelters: Math.max(0, totalShelters - assignedShelters),
          openInvites: Number(openInvitesRow?.count ?? 0),
          confirmedBuildWeek: crew.confirmedBuildWeek,
          strikeCrewCount: crew.strikeCrewCount,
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
