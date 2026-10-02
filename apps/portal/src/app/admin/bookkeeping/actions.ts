"use server";

import { dbAdmin } from "@playa-os/db/client";
import { campYears, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { assertValidCampYearTransition, type CampYearStatus } from "@playa-os/portal-data/contracts/camp-year-status";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError, ForbiddenError, NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { and, eq, sql } from "drizzle-orm";

const KNOWN_ADMIN_ROLES = new Set(["finance", "operations", "membership", "scholarship"]);

async function requireFinanceAdminContext() {
  const ctx = await requireAdminContext();
  const profile = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.id, ctx.profileId), eq(profiles.orgId, ctx.orgId)),
    columns: { role: true, adminRoles: true, isDeveloper: true },
  });
  if (profile?.role === "super_admin" || profile?.isDeveloper === true) return ctx;

  const adminRoles = ((profile?.adminRoles as string[] | null) ?? [])
    .map((role) => role.trim())
    .filter((role) => KNOWN_ADMIN_ROLES.has(role));
  const hasFinance = adminRoles.length === 0 ? profile?.role === "admin" : adminRoles.includes("finance");

  if (!hasFinance) throw new ForbiddenError("Finance role required");
  return ctx;
}
/**
 * Bootstrap the first camp year for an org that has none yet.
 * Creates the year directly in active state. Only permitted when zero camp years
 * exist — every other transition goes through the planning → active → finalized
 * lifecycle (activateYear / closeYear). Admin-gated so it works from both the
 * Bookkeeping banner and the Camp Years settings page.
 */
export async function startCampYear(year: number): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const existing = await dbAdmin.query.campYears.findFirst({
        where: eq(campYears.orgId, orgId),
        columns: { year: true },
      });
      if (existing) {
        throw new ConflictError("This org already has camp years. Use the year lifecycle to manage them.");
      }

      await dbAdmin.insert(campYears).values({
        year,
        status: "active",
        startedAt: new Date().toISOString(),
        orgId,
      });

      invalidate.adminBookkeeping();
      invalidate.settingsYears();
    },
    { action: "startCampYear", extra: { year } },
  );
}

/**
 * Activate a planning year — transitions planning → active.
 * Blocks if a *different* year is currently active. No-ops if the requested year is already active.
 */
export async function activateYear(year: number): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireFinanceAdminContext();

      const currentActive = await getActiveYear(orgId);
      if (currentActive) {
        if (currentActive.year === year) return;
        throw new ConflictError(`Year ${currentActive.year} is already active. Finalize it first.`);
      }

      const row = await dbAdmin.query.campYears.findFirst({
        where: and(eq(campYears.year, year), eq(campYears.orgId, orgId)),
      });
      if (!row) throw new NotFoundError(`Camp year ${year}`);

      assertValidCampYearTransition(row.status as CampYearStatus, "active");

      const updated = await dbAdmin
        .update(campYears)
        .set({ status: "active", startedAt: new Date().toISOString() })
        .where(and(eq(campYears.year, year), eq(campYears.orgId, orgId), eq(campYears.status, "planning")))
        .returning({ year: campYears.year });

      if (updated.length === 0) {
        throw new ConflictError(`Camp year ${year} is no longer in planning state.`);
      }

      invalidate.adminBookkeeping();
      invalidate.settingsYears();
    },
    { action: "activateYear", extra: { year } },
  );
}

/**
 * Close the active year — transitions active → finalized, then creates
 * next year in planning state with rolled-over fee tiers and pricing windows.
 */
export async function closeYear(year: number): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireFinanceAdminContext();

      const row = await dbAdmin.query.campYears.findFirst({
        where: and(eq(campYears.year, year), eq(campYears.orgId, orgId)),
      });
      if (!row) throw new NotFoundError(`Camp year ${year}`);

      if ((row.status as CampYearStatus) !== "active") {
        throw new ConflictError(`Camp year ${year} is ${row.status}, not active. Only active years can be closed.`);
      }

      await dbAdmin.transaction(async (tx) => {
        const updated = await tx
          .update(campYears)
          .set({ status: "finalized", finalizedAt: new Date().toISOString() })
          .where(and(eq(campYears.year, year), eq(campYears.orgId, orgId), eq(campYears.status, "active")))
          .returning({ year: campYears.year });

        if (updated.length === 0) {
          throw new ConflictError(`Camp year ${year} is no longer active.`);
        }

        await tx.execute(sql`SELECT rollover_year(${orgId}::uuid, ${year}, ${year + 1})`);
      });

      invalidate.adminBookkeeping();
      invalidate.settingsYears();
    },
    { action: "closeYear", extra: { year } },
  );
}
