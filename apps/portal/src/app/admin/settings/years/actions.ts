"use server";

import { dbAdmin } from "@playa-os/db/client";
import { campYears } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { assertValidCampYearTransition, type CampYearStatus, requires } from "@playa-os/portal-data/contracts";
import { invalidate } from "@playa-os/portal-infra/cache";
import { NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { and, eq, sql } from "drizzle-orm";

async function getYearStatus(orgId: string, year: number) {
  const row = await dbAdmin.query.campYears.findFirst({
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

      await dbAdmin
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

      // Call the rollover_year RPC function via raw SQL (org-scoped, PLA-1295)
      await dbAdmin.execute(sql`SELECT rollover_year(${orgId}::uuid, ${currentYear}, ${currentYear + 1})`);

      invalidate.settingsYears();
    },
    { action: "beginNewYear", extra: { currentYear } },
  );
}

export async function saveLessonsLearned(year: number, text: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      await dbAdmin
        .update(campYears)
        .set({ lessonsLearned: text })
        .where(and(eq(campYears.year, year), eq(campYears.orgId, orgId)));

      invalidate.settingsYears();
    },
    { action: "saveLessonsLearned", extra: { year } },
  );
}
