"use server";

import { and, eq, sql } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { assertValidCampYearTransition, type CampYearStatus } from "@/lib/contracts";
import { db } from "@/lib/drizzle";
import { campYears } from "@/lib/drizzle/schema/schema";
import { ConflictError, NotFoundError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import type { Result } from "@/lib/errors/result";
import { getActiveYear } from "@/lib/queries/active-year";

/**
 * Activate a planning year — transitions planning → active.
 * Blocks if a *different* year is currently active. No-ops if the requested year is already active.
 */
export async function activateYear(year: number): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      // Check no other year is active
      const currentActive = await getActiveYear(orgId);
      if (currentActive) {
        if (currentActive.year === year) return; // Already active — no-op
        throw new ConflictError(`Year ${currentActive.year} is already active. Finalize it first.`);
      }

      // Get the year to activate
      const row = await db.query.campYears.findFirst({
        where: and(eq(campYears.year, year), eq(campYears.orgId, orgId)),
      });
      if (!row) throw new NotFoundError(`Camp year ${year}`);

      assertValidCampYearTransition(row.status as CampYearStatus, "active");

      await db
        .update(campYears)
        .set({ status: "active", startedAt: new Date().toISOString() })
        .where(and(eq(campYears.year, year), eq(campYears.orgId, orgId)));

      invalidate.adminBookkeeping();
      invalidate.settingsYears();
    },
    { action: "activateYear", extra: { year } },
  );
}

/**
 * Close the active year — transitions active → finalized, then creates
 * next year in planning state with rolled-over fee tiers and pricing windows.
 * Requires year to be in active state (not already finalized).
 */
export async function closeYear(year: number): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const row = await db.query.campYears.findFirst({
        where: and(eq(campYears.year, year), eq(campYears.orgId, orgId)),
      });
      if (!row) throw new NotFoundError(`Camp year ${year}`);

      // Explicit guard: only active years can be closed
      if ((row.status as CampYearStatus) !== "active") {
        throw new ConflictError(`Camp year ${year} is ${row.status}, not active. Only active years can be closed.`);
      }

      // Finalize and rollover atomically
      await db.transaction(async (tx) => {
        await tx
          .update(campYears)
          .set({ status: "finalized", finalizedAt: new Date().toISOString() })
          .where(and(eq(campYears.year, year), eq(campYears.orgId, orgId)));

        // Rollover to next year in planning state
        await tx.execute(sql`SELECT rollover_year(${year}, ${year + 1})`);
      });

      invalidate.adminBookkeeping();
      invalidate.settingsYears();
    },
    { action: "closeYear", extra: { year } },
  );
}
