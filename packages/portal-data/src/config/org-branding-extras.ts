import { dbAdmin } from "@playa-os/db/client";
import { campSettings } from "@playa-os/db/schema";
import { and, eq, inArray } from "drizzle-orm";

/**
 * Optional per-org branding fields with no `organizations` column (PLA-1050). Unlike
 * `name`/`contactEmail` these were never truly camp-wide config — `camp_settings` (org_id, key)
 * is the established per-org key/value home (see `getCronRemindersEnabled` for the pattern).
 * Absent until an admin sets them; callers should treat `null` as "not configured", not an error.
 */
export interface OrgBrandingExtras {
  budgetEmail: string | null;
  classifiedsUrl: string | null;
  instagramHandle: string | null;
}

const KEYS = {
  budgetEmail: "budget_email",
  classifiedsUrl: "classifieds_url",
  instagramHandle: "instagram_handle",
} as const;

export async function getOrgBrandingExtras(orgId: string): Promise<OrgBrandingExtras> {
  const rows = await dbAdmin.query.campSettings.findMany({
    where: and(eq(campSettings.orgId, orgId), inArray(campSettings.key, Object.values(KEYS))),
    columns: { key: true, value: true },
  });
  const byKey = new Map(rows.map((r) => [r.key, r.value]));
  return {
    budgetEmail: byKey.get(KEYS.budgetEmail) ?? null,
    classifiedsUrl: byKey.get(KEYS.classifiedsUrl) ?? null,
    instagramHandle: byKey.get(KEYS.instagramHandle) ?? null,
  };
}
