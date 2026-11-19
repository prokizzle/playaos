"use client";

import { Button, PageHeader, StepIndicator } from "@playaos/ui-kit";

import type { ValidationResult } from "@/lib/migration-mapping-validator";
import type { ConnectMigrationSourceAction, GetSourceSchemaAction } from "@/lib/migration-types";

import type { FinalizeYearsActions } from "./finalize-years-panel";
import { type RecordOrigin, RecordOriginSection } from "./record-origin-section";
import { useRunActivity } from "./run-activity";
import { StepPanel } from "./step-panels";
import { STEPS } from "./steps";
import { type ExecuteState, type ExecuteTable, MigrationWizardProvider, useMigrationWizard } from "./wizard-context";

interface MigrationWizardProps {
  orgName: string;
  connectAction: ConnectMigrationSourceAction;
  schemaAction: GetSourceSchemaAction;
  /** SSE execute endpoint for this org, bound on the server (`/api/orgs/{orgId}/migration/execute`). */
  executeUrl: string;
  /** Org > Import finalize of imported camp years, bound on the server to this org. */
  finalizeActions?: FinalizeYearsActions;
  /**
   * "Record source project", bound on the server to this org. Offered as soon as a source is
   * connected: an org imported before its origin was recorded fails every import at Execute
   * (`origin_unrecorded`), so the recovery cannot wait behind the Execute gate.
   */
  recordOrigin?: RecordOrigin;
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
 * must be retried first). Failed and `incomplete` tables can advance: they are re-runnable in-panel,
 * and whether a year may be finalized is decided by finalize's own per-year pending check, so one
 * held row must not keep the operator from verifying or finalizing the years that are complete.
 * Other steps walk through freely until their own slices add gating.
 */
/** The table statuses a finished run ends in; `pending` and `running` are not. */
const TERMINAL_TABLE_STATUSES: ReadonlySet<ExecuteTable["status"]> = new Set(["done", "incomplete", "error"]);

export function canAdvanceStep(stepId: string | undefined, state: GateState): boolean {
  if (stepId === "connect") return state.connection !== null;
  if (stepId === "map-fields") return state.validation !== null && state.validation.errors.length === 0;
  if (stepId === "execute" || stepId === "verify") {
    const e = state.execute;
    if (e?.status !== "done" || e.error) return false;
    // A run that processed zero tables (empty plan / empty `only`) is not a migration — don't advance.
    return e.tables.length > 0 && e.tables.every((t) => TERMINAL_TABLE_STATUSES.has(t.status));
  }
  return true;
}

function WizardBody({
  orgName,
  connectAction,
  schemaAction,
  executeUrl,
  finalizeActions,
  recordOrigin,
}: MigrationWizardProps) {
  const { currentStep, isFirst, isLast, completeCurrent, next, back, connection, validation, execute } =
    useMigrationWizard();
  const { originRecorded } = useRunActivity();

  const stepId = STEPS[currentStep]?.id;
  const canAdvance = canAdvanceStep(stepId, { connection, validation, execute });
  // The execute panel shows the action itself, in its error, when the run failed for this reason.
  const originInExecute = stepId === "execute" && execute?.errorReason === "origin_unrecorded";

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
        recordOrigin={recordOrigin}
      />

      {recordOrigin && connection && !originInExecute ? (
        <RecordOriginSection
          sessionHandle={connection.sessionHandle}
          recordOrigin={recordOrigin}
          onRecorded={originRecorded}
        />
      ) : null}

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
