import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getProfileQuestionnaireDefinitions } from "@playa-os/portal-data/settings/questionnaire";

import { QuestionnaireSettingsForm } from "./questionnaire-settings-form";

export default async function QuestionnaireSettingsPage() {
  const { orgId } = await requireAdminContext();
  const definitions = await getProfileQuestionnaireDefinitions(orgId);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-2xl">Member onboarding questionnaire</h1>
        <p className="mt-1 max-w-3xl text-base-content/60 text-sm">
          Questions are stored per camp in the database. Map a question to an existing profile or camp-year field when
          possible; every answer is also retained in profile custom fields for camp-specific data.
        </p>
      </div>
      <QuestionnaireSettingsForm definitions={definitions} />
    </div>
  );
}
