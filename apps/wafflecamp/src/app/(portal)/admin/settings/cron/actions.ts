"use server";
import { invalidate } from "@/lib/cache";
import { withErrorHandling } from "@/lib/errors/handler";
import { requirePlayaosAdmin } from "@/lib/playaos/request";
import type { ReminderType } from "@/lib/settings/reminder-settings";
export async function updateReminderSetting(
  type: ReminderType,
  enabled: boolean,
): Promise<{ success: boolean; error?: string }> {
  const result = await withErrorHandling(
    async () => {
      await (await requirePlayaosAdmin()).campSettings.update({ action: "reminder", type, enabled });
      invalidate.settingsCron();
    },
    { action: "updateReminderSetting" },
  );
  return { success: result.success, error: result.success ? undefined : result.error };
}
