import { db } from "@playa-os/db/client";
import {
  applications,
  documents,
  duesSummary,
  memberDuesStatus,
  profiles,
  shelterAssignments,
  shelters,
  shifts,
} from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { SIGNABLE_DOCUMENT_TYPES } from "@playa-os/portal-data/documents/document-types";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, gte, inArray, isNull, sql } from "drizzle-orm";

import { AdminStats } from "@/components/dashboard/admin-stats";

export async function DashboardStats() {
  try {
    const { orgId } = await requireOrgContext();
    const activeYear = await getActiveYear(orgId);
    const year = activeYear?.year ?? new Date().getFullYear();

    const [
      memberCountRow,
      adminCountRow,
      pendingAppsRow,
      duesSummaryRows,
      unpaidRows,
      docsWithSignatureCounts,
      upcomingShiftsRow,
      totalSheltersRow,
      assignedSheltersRow,
      openInvitesRow,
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
        .select({
          id: documents.id,
          signedCount: sql<number>`(SELECT COUNT(*) FROM document_signatures ds WHERE ds.document_id = ${documents.id})`,
        })
        .from(documents)
        .where(
          and(
            eq(documents.orgId, orgId),
            inArray(documents.documentType, SIGNABLE_DOCUMENT_TYPES),
            eq(documents.isActive, true),
            eq(documents.year, year),
          ),
        ),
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
    ]);

    const memberCount = Number(memberCountRow?.count ?? 0);
    const adminCount = Number(adminCountRow?.count ?? 0);
    const totalHeadcount = memberCount + adminCount;
    const pendingApplications = Number(pendingAppsRow?.count ?? 0);
    const totalCollected = duesSummaryRows.reduce((sum, s) => sum + Number(s.totalCollected ?? 0), 0);
    const unpaidMembers = Number(unpaidRows?.count ?? 0);

    const totalSignatures = docsWithSignatureCounts.reduce((sum, d) => sum + Number(d.signedCount ?? 0), 0);
    const expectedSignatures = docsWithSignatureCounts.length * totalHeadcount;
    const documentCompletion = expectedSignatures > 0 ? Math.round((totalSignatures / expectedSignatures) * 100) : 0;

    const upcomingShifts = Number(upcomingShiftsRow?.count ?? 0);
    const totalShelters = Number(totalSheltersRow?.count ?? 0);
    const assignedShelters = Number(assignedSheltersRow?.count ?? 0);
    const availableShelters = Math.max(0, totalShelters - assignedShelters);
    const openInvites = Number(openInvitesRow?.count ?? 0);

    return (
      <AdminStats
        stats={{
          totalHeadcount,
          memberCount,
          adminCount,
          pendingApplications,
          totalCollected,
          unpaidMembers,
          documentCompletion,
          upcomingShifts,
          availableShelters,
          openInvites,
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
