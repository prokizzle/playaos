"use server";

import { dbAdmin } from "@playa-os/db/client";
import { applications, memberCampYears, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ValidationError } from "@playa-os/portal-infra/errors";
import { and, eq, inArray, ne, sql } from "drizzle-orm";

/**
 * Promotes one or more stuck profiles to active membership:
 * - Sets status → "active"
 * - Upgrades role from "applicant" → "member" (leaves member/admin/super_admin untouched)
 * - Upserts a member_camp_years row for the active year (no-op if already exists)
 * - Marks draft applications for the active year as approved
 *
 * All DB writes are wrapped in a transaction to ensure atomicity.
 */
export async function promoteToActive(profileIds: string[]): Promise<{ promoted: number }> {
  // Deduplicate to avoid false validation failures (inArray returns unique rows)
  const uniqueIds = [...new Set(profileIds)];
  if (uniqueIds.length === 0) return { promoted: 0 };

  const { orgId } = await requireAdminContext();

  // Validate all profile IDs belong to this org before writing anything
  const existingProfiles = await dbAdmin
    .select({ id: profiles.id, status: profiles.status })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), inArray(profiles.id, uniqueIds)));

  if (existingProfiles.length !== uniqueIds.length) {
    throw new ValidationError("One or more profiles not found in this organization.");
  }

  // Eligibility guard: refuse to re-promote profiles that are already active
  const alreadyActive = existingProfiles.filter((p) => p.status === "active");
  if (alreadyActive.length > 0) {
    throw new ValidationError("One or more profiles are already active and cannot be re-promoted.");
  }

  const activeYear = await getActiveYear(orgId);

  const promoted = await dbAdmin.transaction(async (tx) => {
    // Atomic guard: ne(status, "active") in the WHERE clause prevents re-promoting a profile
    // that became active between the pre-check above and this UPDATE (TOCTOU race).
    const updatedProfiles = await tx
      .update(profiles)
      .set({
        status: "active",
        // Only upgrade role if currently applicant — leave member/admin/super_admin untouched
        role: sql`CASE WHEN ${profiles.role} = 'applicant' THEN 'member' ELSE ${profiles.role} END`,
      })
      .where(and(eq(profiles.orgId, orgId), inArray(profiles.id, uniqueIds), ne(profiles.status, "active")))
      .returning({ id: profiles.id });

    if (updatedProfiles.length !== uniqueIds.length) {
      throw new ValidationError("One or more profiles are already active and cannot be re-promoted.");
    }

    // Upsert member_camp_years for the active year if one exists
    if (activeYear) {
      const insertRows = uniqueIds.map((userId) => ({
        userId,
        year: activeYear.year,
        orgId,
      }));
      await tx
        .insert(memberCampYears)
        .values(insertRows)
        .onConflictDoNothing({ target: [memberCampYears.userId, memberCampYears.year, memberCampYears.orgId] });
    }

    // Mark draft applications as approved — scoped to the active year only
    if (activeYear) {
      await tx
        .update(applications)
        .set({ status: "approved" })
        .where(
          and(
            eq(applications.orgId, orgId),
            inArray(applications.userId, uniqueIds),
            eq(applications.status, "draft"),
            eq(applications.year, activeYear.year),
          ),
        );
    }

    return updatedProfiles.length;
  });

  invalidate.adminProfiles();
  invalidate.adminAccounts();

  return { promoted };
}
