import { logError, logWarning } from "@/lib/errors/logger";
import { globalBackend } from "@/lib/playaos/flag";
import { assertLegacyBackend, PlayaosDeferredError } from "@/lib/playaos/legacy-only";
import { createServiceClient } from "@/lib/supabase/server";

export type ReminderType =
  | "payment"
  | "onboarding"
  | "documents"
  | "logistics_undecided"
  | "photo_avatar"
  | "photo_fullsize"
  | "attendance_nudge";

export async function getReminderSettings(): Promise<Set<ReminderType>> {
  // reminder_settings is a legacy table with no token-free v1 equivalent.
  assertLegacyBackend("Reminder settings");
  const supabase = createServiceClient();
  // biome-ignore lint/suspicious/noExplicitAny: reminder_settings table not yet in generated Database types
  const { data, error } = await (supabase.from as any)("reminder_settings").select("type, enabled");

  if (error) {
    logError(error, { action: "getReminderSettings" });
    throw new Error(`Failed to load reminder settings: ${error.message ?? "unknown error"}`);
  }

  return new Set(
    (data ?? [])
      .filter((r: { enabled: boolean; type: string }) => r.enabled === true)
      .map((r: { enabled: boolean; type: string }) => r.type as ReminderType),
  );
}

export async function setReminderSetting(type: ReminderType, enabled: boolean): Promise<{ error?: string }> {
  if (globalBackend() === "playaos") {
    const { message } = new PlayaosDeferredError("Reminder settings");
    logWarning(message, { action: "setReminderSetting.skipped.playaosBackend", extra: { type } });
    return { error: message };
  }
  // Service client bypasses RLS. The calling server action (updateReminderSetting)
  // already enforces super_admin via isSuperAdmin() before reaching this code path.
  const supabase = createServiceClient();
  // biome-ignore lint/suspicious/noExplicitAny: reminder_settings table not yet in generated Database types
  const { error } = await (supabase.from as any)("reminder_settings").upsert(
    { type, enabled, updated_at: new Date().toISOString() },
    { onConflict: "type" },
  );
  if (error) return { error: error.message };
  return {};
}
