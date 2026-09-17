"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { generateKitchenBriefing } from "@playa-os/portal-data/ai";
import { setKitchenBriefingSetting } from "@playa-os/portal-data/settings/kitchen-briefing-settings";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ForbiddenError, ValidationError } from "@playa-os/portal-infra/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";

interface BriefingInput {
  date: string;
  menuItems: { meal_type: string; name: string; description: string | null }[];
  headcount: {
    total_present: number;
    vegans: number;
    vegetarians: number;
    gluten_free: number;
    dairy_free: number;
    nut_allergies: number;
  };
}

export async function generateBriefingAction(input: BriefingInput) {
  return withErrorHandling(
    async () => {
      await requireAdminContext();
      return generateKitchenBriefing(input);
    },
    { action: "generateBriefingAction" },
  );
}

export async function updateKitchenBriefingSetting(input: {
  enabled: boolean;
  recipientEmail: string | null;
}): Promise<{ success: boolean; error?: string }> {
  const result = await withErrorHandling(
    async () => {
      const { orgId, role } = await requireAdminContext();
      if (role !== "super_admin") {
        throw new ForbiddenError("Only super admins can change kitchen briefing schedule settings");
      }
      const setResult = await setKitchenBriefingSetting(orgId, {
        enabled: input.enabled,
        recipientEmail: input.recipientEmail,
      });
      if (setResult.error) throw new ValidationError(setResult.error);
      invalidate.adminKitchen();
    },
    { action: "updateKitchenBriefingSetting" },
  );
  return { success: result.success, error: result.success ? undefined : result.error };
}
