"use client";

import { Button, PageHeader, StepIndicator } from "@playaos/ui-kit";

import type { ConnectMigrationSourceAction } from "@/lib/migration-types";

import { StepPanel } from "./step-panels";
import { STEPS } from "./steps";
import { MigrationWizardProvider, useMigrationWizard } from "./wizard-context";

interface MigrationWizardProps {
  orgName: string;
  connectAction: ConnectMigrationSourceAction;
}

function WizardBody({ orgName, connectAction }: MigrationWizardProps) {
  const { currentStep, isFirst, isLast, completeCurrent, next, back, connection } = useMigrationWizard();
  // Step 1 may only be left once a source connection succeeds; later steps walk
  // through freely until their own slices add gating.
  const canAdvance = currentStep !== 0 || connection !== null;

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Migration" subtitle={`Migrate data into ${orgName}`} className="mb-6" />

      <StepIndicator steps={STEPS.map((s) => s.label)} currentStep={currentStep + 1} />

      <StepPanel index={currentStep} connectAction={connectAction} />

      <div className="mt-6 flex justify-between">
        <Button type="button" variant="ghost" onClick={back} disabled={isFirst}>
          Back
        </Button>
        <Button
          type="button"
          variant="primary"
          disabled={!canAdvance}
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
export function MigrationWizard({ orgName, connectAction }: MigrationWizardProps) {
  return (
    <MigrationWizardProvider>
      <WizardBody orgName={orgName} connectAction={connectAction} />
    </MigrationWizardProvider>
  );
}
