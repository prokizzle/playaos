/**
 * Cron reminders toggle: read/write camp_settings.cron_reminders_enabled.
 * Used by the cron job (read only, no auth) and admin settings page (update).
 */

import { dbAdmin } from "@playa-os/db/client";
import { campSettings } from "@playa-os/db/schema";
import { getDefaultOrgId } from "@playa-os/portal-auth/context";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";

const KEY = "cron_reminders_enabled";

/**
 * Read whether reminder cron is enabled. No auth required so it works
 * in the cron route (no user session). Defaults to false if key is missing
 * (reminders off until explicitly enabled).
 */
export async function getCronRemindersEnabled(): Promise<boolean> {
  try {
    // Scope to the org: camp_settings is now composite-PK'd on (org_id, key), so the same
    // key exists per-org. Fails closed (returns false) if no default org is resolvable.
    const orgId = await getDefaultOrgId();
    const row = await dbAdmin.query.campSettings.findFirst({
      where: and(eq(campSettings.orgId, orgId), eq(campSettings.key, KEY)),
      columns: { value: true },
    });

    if (!row?.value) return false;
    return row.value === "true";
  } catch (error) {
    logError(error, { action: "getCronRemindersEnabled" });
    return false; // fail closed: do not send if DB read fails
  }
}

/**
 * Set the cron reminders toggle. Call from admin-only server action.
 */
export async function setCronRemindersEnabled(enabled: boolean): Promise<{ error?: string }> {
  try {
    const orgId = await getDefaultOrgId();
    const value = enabled ? "true" : "false";
    await dbAdmin
      .insert(campSettings)
      .values({ orgId, key: KEY, value })
      .onConflictDoUpdate({
        target: [campSettings.orgId, campSettings.key],
        set: { value },
      });
    return {};
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Unknown error" };
  }
}
