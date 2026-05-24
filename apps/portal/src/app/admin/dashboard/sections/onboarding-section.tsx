import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getOnboardingProgress } from "@playa-os/portal-data/onboarding/progress";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { OnboardingChecklist } from "@playa-os/portal-ui/admin/onboarding-checklist";
import { Check } from "lucide-react";

import { dismissOnboardingAction } from "../onboarding-actions";

export async function OnboardingSection() {
  try {
    const { orgId } = await requireOrgContext();
    const onboarding = await getOnboardingProgress(orgId);

    if (onboarding.dismissed) return null;

    if (onboarding.allComplete) {
      return (
        <div className="alert alert-success">
          <Check className="h-5 w-5" />
          <span>You're all set! Your camp is fully configured.</span>
        </div>
      );
    }

    return (
      <OnboardingChecklist
        items={onboarding.items}
        actions={{
          dismiss: dismissOnboardingAction,
        }}
      />
    );
  } catch (error) {
    if (error instanceof Error && error.constructor.name === "AuthError") throw error;
    logError(error, { action: "dashboard.admin.onboarding" });
    return null;
  }
}
