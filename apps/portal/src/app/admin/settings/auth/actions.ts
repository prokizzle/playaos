"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { type AuthSignInSettings, setAuthSignInSettings } from "@playa-os/portal-data/settings/auth-sign-in";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ForbiddenError } from "@playa-os/portal-infra/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";

export async function updateAuthSignInSettings(
  settings: AuthSignInSettings,
): Promise<{ success: boolean; error?: string }> {
  const result = await withErrorHandling(
    async () => {
      const { role, orgId } = await requireAdminContext();
      if (role !== "super_admin") {
        throw new ForbiddenError("Only super admins can change sign-in options");
      }
      const setResult = await setAuthSignInSettings(orgId, settings);
      if (setResult.error) throw new Error(setResult.error);
      invalidate.settingsAuth();
    },
    { action: "updateAuthSignInSettings" },
  );
  return { success: result.success, error: result.success ? undefined : result.error };
}
