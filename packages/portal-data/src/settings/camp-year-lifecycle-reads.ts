import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { campYears } from "@playa-os/db/schema";
import { and, desc, eq } from "drizzle-orm";

/**
 * Get the active camp year for an org. Returns null if no year is active.
 * Used by Finance pages to gate operations and by Bookkeeping for the dashboard.
 *
 * @deprecated Legacy annual authority (ADR-132). Resolve the request's event with
 * `getRequestEventContext` (portal) or `resolveEventScope`
 * (`@playa-os/portal-data/org/event-scope`) instead. New callers fail
 * `src/__tests__/legacy-camp-year-authority.test.ts`.
 */
export async function getActiveYear(
  orgId: string,
  /** A caller already in a transaction passes it, so the read uses that connection. */
  db: Pick<Tx, "query"> = dbAdmin,
) {
  const row = await db.query.campYears.findFirst({
    where: and(eq(campYears.orgId, orgId), eq(campYears.status, "active")),
  });
  return row ?? null;
}

/**
 * Get the planning camp year for an org. Returns null if no year is in planning.
 * Used by Bookkeeping to show the Year Setup page and dynamic nav item.
 *
 * Planning years are not unique per org, so this returns the newest one: the year being set up,
 * and the export preview's default when no year is active.
 *
 * @deprecated Legacy annual authority (ADR-132). Resolve the request's event with
 * `getRequestEventContext` (portal) or `resolveEventScope`
 * (`@playa-os/portal-data/org/event-scope`) instead. New callers fail
 * `src/__tests__/legacy-camp-year-authority.test.ts`.
 */
export async function getPlanningYear(orgId: string) {
  const row = await dbAdmin.query.campYears.findFirst({
    where: and(eq(campYears.orgId, orgId), eq(campYears.status, "planning")),
    orderBy: [desc(campYears.year)],
  });
  return row ?? null;
}

/**
 * Every camp year in planning, newest first. Bookkeeping offers to activate one only when it is the
 * only one, so an admin never activates the wrong year.
 *
 * @deprecated Legacy annual authority (ADR-132), as {@link getPlanningYear}.
 */
export async function getPlanningYears(orgId: string): Promise<number[]> {
  const rows = await dbAdmin.query.campYears.findMany({
    columns: { year: true },
    where: and(eq(campYears.orgId, orgId), eq(campYears.status, "planning")),
    orderBy: [desc(campYears.year)],
  });
  return rows.map((row) => row.year);
}

/**
 * Returns true when the org has zero camp_years rows.
 * Used to gate the first-year bootstrap CTA on the Bookkeeping page.
 *
 * @deprecated Legacy annual authority (ADR-132). Resolve the request's event with
 * `getRequestEventContext` (portal) or `resolveEventScope`
 * (`@playa-os/portal-data/org/event-scope`) instead. New callers fail
 * `src/__tests__/legacy-camp-year-authority.test.ts`.
 */
export async function hasNoCampYears(orgId: string): Promise<boolean> {
  const row = await dbAdmin.query.campYears.findFirst({
    columns: { year: true },
    where: eq(campYears.orgId, orgId),
  });
  return row === undefined;
}
