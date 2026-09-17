"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import {
  isReminderType,
  type ReminderType,
  setReminderSetting,
} from "@playa-os/portal-data/settings/reminder-settings";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ForbiddenError, ValidationError } from "@playa-os/portal-infra/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";

export async function updateReminderSetting(
  type: string,
  enabled: boolean,
): Promise<{ success: boolean; error?: string }> {
  const result = await withErrorHandling(
    async () => {
      const { orgId, role } = await requireAdminContext();
      if (role !== "super_admin") {
        throw new ForbiddenError("Only super admins can change reminder settings");
      }
      if (!isReminderType(type)) {
        throw new ValidationError(`Unknown reminder type: ${type}`);
      }
      const setResult = await setReminderSetting(orgId, type as ReminderType, enabled);
      if (setResult.error) throw new Error(setResult.error);
      invalidate.settingsCron();
    },
    { action: "updateReminderSetting" },
  );
  return { success: result.success, error: result.success ? undefined : result.error };
}
