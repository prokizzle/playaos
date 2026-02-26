/**
 * Cron reminders toggle: read/write camp_settings.cron_reminders_enabled.
 * Used by the cron job (read only, no auth) and admin settings page (update).
 */

import { logError } from "@/lib/errors/logger";
import { createClient, createServiceClient } from "@/lib/supabase/server";

const KEY = "cron_reminders_enabled";

/**
 * Read whether reminder cron is enabled. Uses service client so it works
 * in the cron route (no user session). Defaults to false if key is missing (reminders off until explicitly enabled).
 */
export async function getCronRemindersEnabled(): Promise<boolean> {
  const supabase = createServiceClient();
  const { data, error } = await supabase.from("camp_settings").select("value").eq("key", KEY).maybeSingle();

  if (error) {
    logError(error, { action: "getCronRemindersEnabled" });
    return false; // fail closed: do not send if DB read fails
  }
  if (!data?.value) return false;
  return data.value === "true";
}

/**
 * Set the cron reminders toggle. Call from admin-only server action.
 * Requires authenticated admin (RLS on camp_settings).
 */
export async function setCronRemindersEnabled(enabled: boolean): Promise<{ error?: string }> {
  const supabase = await createClient();
  const value = enabled ? "true" : "false";
  const { error } = await supabase.from("camp_settings").upsert({ key: KEY, value }, { onConflict: "key" });
  if (error) return { error: error.message };
  return {};
}
