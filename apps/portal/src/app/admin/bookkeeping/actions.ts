"use server";

import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import {
  activateCampYear,
  finalizeCampYear,
  startCampYear as startLifecycleYear,
} from "@playa-os/portal-data/settings/camp-year-lifecycle";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { and, eq } from "drizzle-orm";

import { type CampYearEventOutcome, runCampYearLifecycle } from "@/lib/camp-year-lifecycle";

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
 * Bootstrap the first camp year for an org that has none yet, directly as active, with its main
 * event, from the Bookkeeping banner or the Camp Years settings page. Finance-gated, as activateYear.
 */
export async function startCampYear(year: number): Promise<Result<CampYearEventOutcome[]>> {
  return withErrorHandling(
    async () => {
      // Starting directly as active publishes the year's event when it has dates: the finance gate.
      const { orgId } = await requireFinanceAdminContext();
      const started = await runCampYearLifecycle(() => startLifecycleYear(orgId, year));
      invalidate.adminBookkeeping();
      invalidate.settingsYears();
      return [started];
    },
    { action: "startCampYear", extra: { year } },
  );
}

/**
 * planning → active. Blocks if a different year is active; a year already active only re-syncs its
 * event. The event is published only when it already has dates and a timezone.
 */
export async function activateYear(year: number): Promise<Result<CampYearEventOutcome[]>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireFinanceAdminContext();
      const activated = await runCampYearLifecycle(() => activateCampYear(orgId, year));
      invalidate.adminBookkeeping();
      invalidate.settingsYears();
      return [activated];
    },
    { action: "activateYear", extra: { year } },
  );
}

/**
 * Close the active year (active → finalized, archiving its event), then start next year and make it
 * active, with its own event and the rolled-over vendors, inventory and important dates, in one
 * transaction. A next year that cannot be activated stays in planning and its outcome says why.
 * Fee tiers and pricing windows are not copied; they are set up for the new year's event.
 */
export async function closeYear(year: number): Promise<Result<CampYearEventOutcome[]>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireFinanceAdminContext();
      const closed = await runCampYearLifecycle(() => finalizeCampYear(orgId, year, { rollover: true }));
      invalidate.adminBookkeeping();
      invalidate.settingsYears();
      return [{ year: closed.year, event: closed.event }, ...(closed.next ? [closed.next] : [])];
    },
    { action: "closeYear", extra: { year } },
  );
}
