"use client";

import type { JSX } from "react";
import { useState } from "react";

import { JoinForm } from "./components/join-form";
import { RvForm } from "./components/rv-form";
import { ShelterPathPicker } from "./components/shelter-path-picker";
import { TentForm } from "./components/tent-form";
import { useOnboardingNavigation as useRouter } from "./flow-context";
import { deriveShelterWizardView } from "./shelter-wizard.selectors";
import type {
  ShelterPath,
  ShelterSearchResult,
  ShelterWizardActions,
  ShelterWizardProps,
} from "./shelter-wizard.types";

export type { ShelterSearchResult, ShelterWizardActions };

export function ShelterWizard({ actions, firstName }: ShelterWizardProps): JSX.Element {
  const router = useRouter();
  const [path, setPath] = useState<ShelterPath | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const activeView = deriveShelterWizardView({ path });

  async function handleUndecided() {
    setIsSubmitting(true);
    setError(null);
    const result = await actions.markShelterWizardDone();
    if (result.success) {
      setIsSubmitting(false);
      await router.refresh();
    } else {
      setError(result.error ?? "Something went wrong. Please try again.");
      setIsSubmitting(false);
    }
  }

  if (activeView === "tent") {
    return <TentForm actions={actions} onBack={() => setPath(null)} firstName={firstName} />;
  }

  if (activeView === "rv-payer") {
    return <RvForm actions={actions} onBack={() => setPath(null)} firstName={firstName} />;
  }

  if (activeView === "join") {
    return <JoinForm actions={actions} onBack={() => setPath(null)} />;
  }

  return (
    <ShelterPathPicker error={error} isSubmitting={isSubmitting} onSelectPath={setPath} onUndecided={handleUndecided} />
  );
}
