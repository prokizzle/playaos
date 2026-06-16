"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import type { MemberFeatureAccess } from "@playa-os/portal-data/settings/member-features";
import { setMemberFeatureAccess } from "@playa-os/portal-data/settings/member-features-store";
import { invalidate } from "@playa-os/portal-infra/cache";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";

/**
 * Update member-feature toggles. Admin/super_admin only — requireAdminContext
 * throws for anyone else (server actions are independently POST-callable).
 */
export async function updateMemberFeatureAccess(
  partial: MemberFeatureAccess,
): Promise<{ success: boolean; error?: string }> {
  const result = await withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const setResult = await setMemberFeatureAccess(orgId, partial);
      if (setResult.error) throw new Error(setResult.error);
      invalidate.settingsMemberFeatures();
    },
    { action: "updateMemberFeatureAccess" },
  );
  return { success: result.success, error: result.success ? undefined : result.error };
}
