import { getActiveYear } from "@playa-os/portal-data/queries/active-year";

/**
 * Resolve the active camp year for an org, falling back to the current
 * calendar year if no row is configured. Returned alongside the raw row so
 * callers can read `startedAt` for gate-countdown logic.
 */
export async function resolveActiveYear(orgId: string): Promise<{
  year: number;
  startedAt: string | Date | null | undefined;
}> {
  const activeYear = await getActiveYear(orgId);
  return {
    year: activeYear?.year ?? new Date().getFullYear(),
    startedAt: activeYear?.startedAt,
  };
}
