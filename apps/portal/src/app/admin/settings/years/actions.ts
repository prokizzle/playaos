"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import {
  finalizeCampYear,
  resyncCampYear,
  rolloverCampYear,
  saveCampYearLessons,
} from "@playa-os/portal-data/settings/camp-year-lifecycle";
import { invalidate } from "@playa-os/portal-infra/cache";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import type { Result } from "@playa-os/portal-infra/errors/result";

import { type CampYearEventOutcome, runCampYearLifecycle } from "@/lib/camp-year-lifecycle";
import { requireFinanceOrgCaller } from "@/lib/finance-payments-scope";

/**
 * active → finalized through the camp-year lifecycle, archiving the year's event. No rollover.
 * Archiving is terminal, so the finance gate, as the bookkeeping close: a sub-role admin without
 * finance (scholarship, membership) may not call it directly.
 */
export async function finalizeYear(year: number): Promise<Result<CampYearEventOutcome[]>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireFinanceOrgCaller();
      const closed = await runCampYearLifecycle(() => finalizeCampYear(orgId, year, { rollover: false }));
      invalidate.settingsYears();
      return [{ year: closed.year, event: closed.event }];
    },
    { action: "finalizeYear", extra: { year } },
  );
}

/**
 * Start the year after a finalized one and make it active, minting or adopting its event. Activation
 * can publish a dated event, so the finance gate, as activateYear.
 */
export async function beginNewYear(currentYear: number): Promise<Result<CampYearEventOutcome[]>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireFinanceOrgCaller();
      const next = await runCampYearLifecycle(() => rolloverCampYear(orgId, currentYear));
      invalidate.settingsYears();
      invalidate.adminBookkeeping();
      return [next];
    },
    { action: "beginNewYear", extra: { currentYear } },
  );
}

/**
 * Re-check a year's event link without changing its status: the way back for a year whose mapping
 * is unresolved, after the admin re-dated or archived the events that made it ambiguous.
 */
export async function resyncYear(year: number): Promise<Result<CampYearEventOutcome[]>> {
  return withErrorHandling(
    async () => {
      // A re-check can publish an active year's dated draft: the finance gate, as activateYear.
      const { orgId } = await requireFinanceOrgCaller();
      const resynced = await runCampYearLifecycle(() => resyncCampYear(orgId, year));
      invalidate.settingsYears();
      invalidate.adminBookkeeping();
      return [resynced];
    },
    { action: "resyncYear", extra: { year } },
  );
}

export async function saveLessonsLearned(year: number, text: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      await runCampYearLifecycle(() => saveCampYearLessons(orgId, year, text));
      invalidate.settingsYears();
    },
    { action: "saveLessonsLearned", extra: { year } },
  );
}
