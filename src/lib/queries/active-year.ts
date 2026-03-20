import { and, eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { campYears } from "@/lib/drizzle/schema/schema";

/**
 * Get the active camp year for an org. Returns null if no year is active.
 * Used by Finance pages to gate operations and by Bookkeeping for the dashboard.
 */
export async function getActiveYear(orgId: string) {
  const row = await db.query.campYears.findFirst({
    where: and(eq(campYears.orgId, orgId), eq(campYears.status, "active")),
  });
  return row ?? null;
}

/**
 * Get the planning camp year for an org. Returns null if no year is in planning.
 * Used by Bookkeeping to show the Year Setup page and dynamic nav item.
 */
export async function getPlanningYear(orgId: string) {
  const row = await db.query.campYears.findFirst({
    where: and(eq(campYears.orgId, orgId), eq(campYears.status, "planning")),
  });
  return row ?? null;
}
