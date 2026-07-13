"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import type { CustomFieldDefinition } from "@playa-os/portal-data/contracts/custom-fields";
import { setProfileQuestionnaireDefinitions } from "@playa-os/portal-data/settings/questionnaire";
import { invalidate } from "@playa-os/portal-infra/cache";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";

export async function updateQuestionnaireMappings(
  definitions: CustomFieldDefinition[],
): Promise<{ success: boolean; error?: string }> {
  const result = await withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      await setProfileQuestionnaireDefinitions(orgId, definitions);
      invalidate.settingsQuestionnaire();
    },
    { action: "updateQuestionnaireMappings" },
  );
  return { success: result.success, error: result.success ? undefined : result.error };
}
