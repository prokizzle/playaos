/**
 * Configurable dues tiers from fee_tiers (DB).
 * Use for pay-dues flow and admin; falls back to static DUES_TIERS when no tiers exist for the year.
 */

import { and, asc, eq } from "drizzle-orm";

import { getDefaultOrgId } from "@/lib/auth/clerk";
import { DUES_TIERS, type DuesTierInfo } from "@/lib/content";
import { db } from "@/lib/drizzle";
import { feeTiers } from "@/lib/drizzle/schema/schema";

const RV_TIER_NAMES = ["rv_30amp", "rv_50amp"];

/**
 * Fetches active dues tiers for a year from fee_tiers (excludes RV add-on tiers).
 * Returns fallback DUES_TIERS when DB has no dues tiers for the year.
 */
export async function getDuesTiers(year: number): Promise<DuesTierInfo[]> {
  const orgId = await getDefaultOrgId();

  const rows = await db.query.feeTiers.findMany({
    columns: { name: true, displayName: true, amount: true, guideline: true, description: true },
    where: and(eq(feeTiers.year, year), eq(feeTiers.isActive, true), eq(feeTiers.orgId, orgId)),
    orderBy: [asc(feeTiers.amount)],
  });

  const filtered = rows.filter((r) => !RV_TIER_NAMES.includes(r.name));

  if (!filtered.length) {
    return [...DUES_TIERS];
  }

  return filtered.map((r) => ({
    id: r.name,
    name: r.displayName ?? r.name,
    amount: Number(r.amount),
    guideline: r.guideline ?? "",
    description: r.description ?? "",
  }));
}
