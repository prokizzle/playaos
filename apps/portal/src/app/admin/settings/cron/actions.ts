"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { setCronRemindersEnabled } from "@playa-os/portal-data/settings/cron-reminders";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ForbiddenError } from "@playa-os/portal-infra/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";

export async function updateCronRemindersEnabled(enabled: boolean): Promise<{ success: boolean; error?: string }> {
  const result = await withErrorHandling(
    async () => {
      const { role } = await requireAdminContext();
      if (role !== "super_admin") {
        throw new ForbiddenError("Only super admins can change this setting");
      }
      const setResult = await setCronRemindersEnabled(enabled);
      if (setResult.error) throw new Error(setResult.error);
      invalidate.settingsCron();
    },
    { action: "updateCronRemindersEnabled" },
  );
  return { success: result.success, error: result.success ? undefined : result.error };
}
