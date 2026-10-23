// Internal legacy writer, reached only through the camp-settings facade. No "use server":
// that would expose each export as a Server Action that bypasses backend selection.

import { getAdminRolesFromProfile, isSuperAdmin } from "@/lib/auth/abilities";
import { invalidate } from "@/lib/cache";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import type { ReminderType } from "@/lib/settings/reminder-settings";
import { setReminderSetting } from "@/lib/settings/reminder-settings";
import { createClient } from "@/lib/supabase/server";

export async function updateReminderSetting(
  type: ReminderType,
  enabled: boolean,
): Promise<{ success: boolean; error?: string }> {
  const result = await withErrorHandling(
    async () => {
      const { id } = await requireAuth();
      const supabase = await createClient();
      const { data: profile } = await supabase
        .from("profiles")
        .select("role, admin_roles, is_developer")
        .eq("id", id)
        .single();
      const superAdmin = isSuperAdmin(getAdminRolesFromProfile(profile), profile?.is_developer === true);
      if (!profile || !superAdmin) {
        throw new Error("Only super admins can change this setting");
      }
      const setResult = await setReminderSetting(type, enabled);
      if (setResult.error) throw new Error(setResult.error);
      invalidate.settingsCron();
    },
    { action: "updateReminderSetting" },
  );
  return { success: result.success, error: result.success ? undefined : result.error };
}
