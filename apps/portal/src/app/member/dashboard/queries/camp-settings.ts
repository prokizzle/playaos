import { dbAdmin } from "@playa-os/db/client";
import { campSettings } from "@playa-os/db/schema";
import { eq } from "drizzle-orm";

import type { CampSettings } from "@/components/dashboard/getting-started-checklist";

/**
 * Flatten the `camp_settings` key/value rows into a single CampSettings object.
 */
export async function getCampSettingsMap(orgId: string): Promise<CampSettings> {
  const rows = await dbAdmin.query.campSettings.findMany({
    where: eq(campSettings.orgId, orgId),
    columns: { key: true, value: true },
  });
  const map: CampSettings = {};
  for (const row of rows ?? []) {
    map[row.key as keyof CampSettings] = row.value;
  }
  return map;
}
