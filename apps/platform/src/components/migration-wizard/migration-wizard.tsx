"use client";

import { Button, PageHeader, StepIndicator } from "@playaos/ui-kit";

import type { ValidationResult } from "@/lib/migration-mapping-validator";
import type { ConnectMigrationSourceAction, GetSourceSchemaAction } from "@/lib/migration-types";

import type { FinalizeYearsActions } from "./finalize-years-panel";
import { StepPanel } from "./step-panels";
import { STEPS } from "./steps";
import { type ExecuteState, MigrationWizardProvider, useMigrationWizard } from "./wizard-context";

interface MigrationWizardProps {
  orgName: string;
  connectAction: ConnectMigrationSourceAction;
  schemaAction: GetSourceSchemaAction;
  /** SSE execute endpoint for this org, bound on the server (`/api/orgs/{orgId}/migration/execute`). */
  executeUrl: string;
  /** Org > Import finalize of imported camp years, bound on the server to this org. */
  finalizeActions?: FinalizeYearsActions;
}

interface GateState {
  connection: unknown;
  validation: ValidationResult | null;
  execute: ExecuteState | null;
}

/**
 * Per-step exit gate. `connect` needs a live connection; `map-fields` needs a mapping plan that
 * validates clean; `execute` needs a *finished* run where every table reached a terminal state (so an
 * aborted/partial run with still-`pending` tables can't advance) and no fatal run-level error (which
 * must be retried first). Failed individual tables can advance — they're re-runnable in-panel.
 * Other steps walk through freely until their own slices add gating.
 */
export function canAdvanceStep(stepId: string | undefined, state: GateState): boolean {
  if (stepId === "connect") return state.connection !== null;
  if (stepId === "map-fields") return state.validation !== null && state.validation.errors.length === 0;
  if (stepId === "execute" || stepId === "verify") {
    const e = state.execute;
    if (e?.status !== "done" || e.error) return false;
    // A run that processed zero tables (empty plan / empty `only`) is not a migration — don't advance.
    return e.tables.length > 0 && e.tables.every((t) => t.status === "done" || t.status === "error");
  }
  return true;
}

function WizardBody({ orgName, connectAction, schemaAction, executeUrl, finalizeActions }: MigrationWizardProps) {
  const { currentStep, isFirst, isLast, completeCurrent, next, back, connection, validation, execute } =
    useMigrationWizard();

  const stepId = STEPS[currentStep]?.id;
  const canAdvance = canAdvanceStep(stepId, { connection, validation, execute });

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Migration" subtitle={`Migrate data into ${orgName}`} className="mb-6" />

      <StepIndicator steps={STEPS.map((s) => s.label)} currentStep={currentStep + 1} />

      <StepPanel
        index={currentStep}
        connectAction={connectAction}
        schemaAction={schemaAction}
        executeUrl={executeUrl}
        orgName={orgName}
        finalizeActions={finalizeActions}
      />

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
export function MigrationWizard(props: MigrationWizardProps) {
  return (
    <MigrationWizardProvider>
      <WizardBody {...props} />
    </MigrationWizardProvider>
  );
}
