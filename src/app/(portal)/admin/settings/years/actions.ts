"use server";

import { and, eq, sql } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { assertValidCampYearTransition, type CampYearStatus, requires } from "@/lib/contracts";
import { db } from "@/lib/drizzle";
import { campYears } from "@/lib/drizzle/schema/schema";
import { NotFoundError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import type { Result } from "@/lib/errors/result";

async function getYearStatus(orgId: string, year: number) {
  const row = await db.query.campYears.findFirst({
    where: and(eq(campYears.year, year), eq(campYears.orgId, orgId)),
    columns: { status: true },
  });
  if (!row) throw new NotFoundError(`Camp year ${year}`);
  return row.status;
}

export async function finalizeYear(year: number): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const status = await getYearStatus(orgId, year);

      // Contract: validate transition to finalized
      assertValidCampYearTransition(status as CampYearStatus, "finalized");

      await db
        .update(campYears)
        .set({ status: "finalized", finalizedAt: new Date().toISOString() })
        .where(and(eq(campYears.year, year), eq(campYears.orgId, orgId)));

      invalidate.settingsYears();
    },
    { action: "finalizeYear", extra: { year } },
  );
}

export async function beginNewYear(currentYear: number): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const status = await getYearStatus(orgId, currentYear);

      // Contract: rollover requires the source year to be finalized
      requires(
        (status as CampYearStatus) === "finalized",
        `Camp year ${currentYear} must be finalized before starting a new year`,
      );

      // Call the rollover_year RPC function via raw SQL
      await db.execute(sql`SELECT rollover_year(${currentYear}, ${currentYear + 1})`);

      invalidate.settingsYears();
    },
    { action: "beginNewYear", extra: { currentYear } },
  );
}

export async function saveLessonsLearned(year: number, text: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      await db
        .update(campYears)
        .set({ lessonsLearned: text })
        .where(and(eq(campYears.year, year), eq(campYears.orgId, orgId)));

      invalidate.settingsYears();
    },
    { action: "saveLessonsLearned", extra: { year } },
  );
}
