"use client";

import { Button, PageHeader, StepIndicator } from "@playaos/ui-kit";

import { StepPanel } from "./step-panels";
import { STEPS } from "./steps";
import { MigrationWizardProvider, useMigrationWizard } from "./wizard-context";

function WizardBody({ orgName }: { orgName: string }) {
  const { currentStep, isFirst, isLast, completeCurrent, next, back } = useMigrationWizard();

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Migration" subtitle={`Migrate data into ${orgName}`} className="mb-6" />

      <StepIndicator steps={STEPS.map((s) => s.label)} currentStep={currentStep + 1} />

      <StepPanel index={currentStep} />

      <div className="mt-6 flex justify-between">
        <Button type="button" variant="ghost" onClick={back} disabled={isFirst}>
          Back
        </Button>
        <Button
          type="button"
          variant="primary"
          onClick={() => {
            // On the last step this marks it complete; next() is a no-op past the end,
            // so "Finish" stays clickable rather than being a dead, disabled label.
            completeCurrent();
            next();
          }}
        >
          {isLast ? "Finish" : "Continue"}
        </Button>
      </div>
    </div>
  );
}

/** The migration wizard shell: step indicator, the active step panel, and gated navigation. */
export function MigrationWizard({ orgName }: { orgName: string }) {
  return (
    <MigrationWizardProvider>
      <WizardBody orgName={orgName} />
    </MigrationWizardProvider>
  );
}
