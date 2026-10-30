import { dbAdmin } from "@playa-os/db/client";
import { applications, memberCampYears, profiles } from "@playa-os/db/schema";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { ValidationError } from "@playa-os/portal-infra/errors";
import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm";

/**
 * Promotes one or more stuck profiles to active membership:
 * - Sets status → "active"
 * - Upgrades role from "applicant" → "member" (leaves member/admin/super_admin untouched)
 * - Upserts a member_camp_years row for the active year (no-op if already exists)
 * - Marks draft applications for the active year as approved
 *
 * All DB writes are wrapped in a transaction to ensure atomicity.
 */
export async function promoteToActive(orgId: string, profileIds: string[]): Promise<{ promoted: number }> {
  // Deduplicate to avoid false validation failures (inArray returns unique rows)
  const uniqueIds = [...new Set(profileIds)];
  if (uniqueIds.length === 0) return { promoted: 0 };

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
  if (!activeYear) throw new ValidationError("Configure an active camp year before promoting profiles");

  const promoted = await dbAdmin.transaction(async (tx) => {
    // Approve the active-year application before changing profile status: the
    // database's application/profile sync trigger validates this ordering.
    await tx
      .insert(applications)
      .values(uniqueIds.map((userId) => ({ userId, year: activeYear.year, orgId, status: "approved" })))
      .onConflictDoUpdate({
        target: [applications.userId, applications.year],
        targetWhere: isNull(applications.eventId),
        set: { status: "approved" },
        setWhere: eq(applications.orgId, orgId),
      });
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

    return updatedProfiles.length;
  });

  return { promoted };
}
