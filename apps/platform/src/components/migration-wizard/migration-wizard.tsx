"use client";

import { Button, PageHeader, StepIndicator } from "@playaos/ui-kit";

import type { ConnectMigrationSourceAction, GetSourceSchemaAction } from "@/lib/migration-types";

import { StepPanel } from "./step-panels";
import { STEPS } from "./steps";
import { MigrationWizardProvider, useMigrationWizard } from "./wizard-context";

interface MigrationWizardProps {
  orgName: string;
  connectAction: ConnectMigrationSourceAction;
  schemaAction: GetSourceSchemaAction;
}

function WizardBody({ orgName, connectAction, schemaAction }: MigrationWizardProps) {
  const { currentStep, isFirst, isLast, completeCurrent, next, back, connection, validation } = useMigrationWizard();

  // Per-step exit gates: `connect` needs a live connection; `map-fields` needs a mapping plan that
  // validates clean (computed in MapFieldsPanel, read here so the shell doesn't import the validator).
  // Later steps walk through freely until their own slices add gating.
  const stepId = STEPS[currentStep]?.id;
  const canAdvance =
    stepId === "connect"
      ? connection !== null
      : stepId === "map-fields"
        ? validation !== null && validation.errors.length === 0
        : true;

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Migration" subtitle={`Migrate data into ${orgName}`} className="mb-6" />

      <StepIndicator steps={STEPS.map((s) => s.label)} currentStep={currentStep + 1} />

      <StepPanel index={currentStep} connectAction={connectAction} schemaAction={schemaAction} />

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
export function MigrationWizard({ orgName, connectAction, schemaAction }: MigrationWizardProps) {
  return (
    <MigrationWizardProvider>
      <WizardBody orgName={orgName} connectAction={connectAction} schemaAction={schemaAction} />
    </MigrationWizardProvider>
  );
}
