"use server";

import { db } from "@playa-os/db/client";
import { memberCampYears, memberDuesStatus, profiles, shelters } from "@playa-os/db/schema";
import { requireAdminContext, requireOrgContext } from "@playa-os/portal-auth/context";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";
import { AuthError } from "@playa-os/portal-infra/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq, inArray } from "drizzle-orm";

const CSV_HEADERS = [
  "email",
  "first_name",
  "last_name",
  "unsubscribed",
  "has_paid_base_dues",
  "has_paid_rv_dues",
  "owns_rv_shelter",
  "shelter_type",
  "member_status",
  "role",
  "is_attending",
] as const;

/** Escape a CSV field: wrap in quotes if it contains commas, quotes, or newlines */
function csvEscape(value: string): string {
  if (value.includes(",") || value.includes('"') || value.includes("\n")) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * Export active/approved members as CSV matching Resend's contact import format.
 * Custom properties mirror the Resend analytics adapter mapping.
 */
export async function exportMembersForResend() {
  return withErrorHandling(
    async () => {
      const user = await requireOrgContext();
      const { orgId } = await requireAdminContext();

      // Verify admin role
      const adminProfile = await db.query.profiles.findFirst({
        where: and(eq(profiles.id, user.profileId), eq(profiles.orgId, orgId)),
        columns: { role: true },
      });

      if (!adminProfile || (adminProfile.role !== "admin" && adminProfile.role !== "super_admin")) {
        throw new AuthError("Admin access required");
      }

      // 1. Fetch active/approved profiles. Scope year-keyed data (attendance, dues,
      // shelters) to the org's active camp year — not the server clock, which would
      // return next year's (empty) data off-season after the calendar rolls over.
      const currentYear = await getActiveCampYear(orgId);
      const activeProfiles = await db.query.profiles.findMany({
        where: and(eq(profiles.orgId, orgId), inArray(profiles.status, ["active", "approved"])),
        columns: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          status: true,
          role: true,
        },
      });

      if (!activeProfiles || activeProfiles.length === 0) {
        return `${CSV_HEADERS.join(",")}\n`;
      }

      const userIds = activeProfiles.map((p) => p.id);

      // Fetch attending status from member_camp_years
      const campYearRows = await db.query.memberCampYears.findMany({
        where: and(
          eq(memberCampYears.year, currentYear),
          eq(memberCampYears.orgId, orgId),
          eq(memberCampYears.attendanceResponse, "attending"),
          inArray(memberCampYears.userId, userIds),
        ),
        columns: { userId: true },
      });
      const attendingSet = new Set(campYearRows.map((cy) => cy.userId));

      // 2. Fetch dues status for members in this org
      const duesRows = await db
        .select({
          userId: memberDuesStatus.userId,
          hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues,
          hasPaidRvDues: memberDuesStatus.hasPaidRvDues,
          ownsRvShelter: memberDuesStatus.ownsRvShelter,
        })
        .from(memberDuesStatus)
        .where(
          and(
            inArray(memberDuesStatus.userId, userIds),
            eq(memberDuesStatus.orgId, orgId),
            eq(memberDuesStatus.year, currentYear),
          ),
        );

      const duesMap = new Map(duesRows.map((d) => [d.userId, d]));

      // 3. Fetch shelters for current year
      const shelterRows = await db.query.shelters.findMany({
        where: and(eq(shelters.year, currentYear), eq(shelters.orgId, orgId), inArray(shelters.ownerUserId, userIds)),
        columns: { ownerUserId: true, shelterType: true },
      });

      const shelterMap = new Map(shelterRows.map((s) => [s.ownerUserId, s.shelterType]));

      // Build CSV rows
      const rows = activeProfiles.map((p) => {
        const dues = duesMap.get(p.id);
        const shelterType = shelterMap.get(p.id) ?? "none";

        const values: string[] = [
          p.email ?? "",
          p.firstName ?? "",
          p.lastName ?? "",
          "false", // unsubscribed
          String(dues?.hasPaidBaseDues === true),
          String(dues?.hasPaidRvDues === true),
          String(dues?.ownsRvShelter === true),
          shelterType,
          p.status ?? "unknown",
          p.role ?? "member",
          String(attendingSet.has(p.id)),
        ];

        return values.map(csvEscape).join(",");
      });

      return `${CSV_HEADERS.join(",")}\n${rows.join("\n")}\n`;
    },
    { action: "exportMembersForResend" },
  );
}
