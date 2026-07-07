/**
 * Configurable dues tiers from fee_tiers (DB).
 * Use for pay-dues flow and admin. Returns an empty array when the camp has
 * no active non-RV tiers configured for the year — callers must handle empty.
 */

import { dbAdmin } from "@playa-os/db/client";
import { feeTiers } from "@playa-os/db/schema";
import { getDefaultOrgId } from "@playa-os/portal-auth/context";
import { and, asc, eq } from "drizzle-orm";

import type { DuesTierInfo } from "@/lib/content";

/**
 * Fetches active dues tiers for a year from fee_tiers (excludes RV add-on tiers).
 * Returns an empty array when the camp has no dues tiers configured — no
 * hardcoded fallback. Callers must render an empty state.
 */
export async function getDuesTiers(year: number, orgId?: string): Promise<DuesTierInfo[]> {
  const resolvedOrgId = orgId ?? (await getDefaultOrgId());

  const rows = await dbAdmin.query.feeTiers.findMany({
    columns: { name: true, displayName: true, amount: true, guideline: true, description: true },
    where: and(eq(feeTiers.year, year), eq(feeTiers.isActive, true), eq(feeTiers.orgId, resolvedOrgId)),
    orderBy: [asc(feeTiers.amount)],
  });

  return rows
    .filter((r) => !r.name.startsWith("rv_"))
    .map((r) => ({
      id: r.name,
      name: r.displayName ?? r.name,
      amount: Number(r.amount),
      guideline: r.guideline ?? "",
      description: r.description ?? "",
    }));
}
