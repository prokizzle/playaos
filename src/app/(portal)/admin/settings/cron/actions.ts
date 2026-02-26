"use server";

import { invalidate } from "@/lib/cache";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { setCronRemindersEnabled } from "@/lib/settings/cron-reminders";
import { createClient } from "@/lib/supabase/server";

export async function updateCronRemindersEnabled(enabled: boolean): Promise<{ success: boolean; error?: string }> {
  const result = await withErrorHandling(
    async () => {
      const { id } = await requireAuth();
      const supabase = await createClient();
      const { data: profile } = await supabase.from("profiles").select("role").eq("id", id).single();
      if (!profile || profile.role !== "super_admin") {
        throw new Error("Only super admins can change this setting");
      }
      const setResult = await setCronRemindersEnabled(enabled);
      if (setResult.error) throw new Error(setResult.error);
      invalidate.settingsCron();
    },
    { action: "updateCronRemindersEnabled" },
  );
  return { success: result.success, error: result.success ? undefined : result.error };
}
