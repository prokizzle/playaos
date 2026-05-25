/**
 * Cron reminders toggle: read/write camp_settings.cron_reminders_enabled.
 * Used by the cron job (read only, no auth) and admin settings page (update).
 */

import { db } from "@playa-os/db/client";
import { campSettings } from "@playa-os/db/schema";
import { getDefaultOrgId } from "@playa-os/portal-auth/context";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { eq } from "drizzle-orm";

const KEY = "cron_reminders_enabled";

/**
 * Read whether reminder cron is enabled. No auth required so it works
 * in the cron route (no user session). Defaults to false if key is missing
 * (reminders off until explicitly enabled).
 */
export async function getCronRemindersEnabled(): Promise<boolean> {
  try {
    const row = await db.query.campSettings.findFirst({
      where: eq(campSettings.key, KEY),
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
    await db.insert(campSettings).values({ orgId, key: KEY, value }).onConflictDoUpdate({
      target: campSettings.key,
      set: { value },
    });
    return {};
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Unknown error" };
  }
}
