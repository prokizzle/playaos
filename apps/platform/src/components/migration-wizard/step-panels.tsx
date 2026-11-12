"use client";

import dynamic from "next/dynamic";

import { Card } from "@playaos/ui-kit";

import type { ConnectMigrationSourceAction, GetSourceSchemaAction } from "@/lib/migration-types";

import { ConnectPanel } from "./connect-panel";
import { ExecutePanel } from "./execute-panel";
import type { FinalizeYearsActions } from "./finalize-years-panel";
import { InspectPanel } from "./inspect-panel";
import type { RecordOrigin } from "./record-origin-section";
import { STEPS } from "./steps";
import { VerifyPanel } from "./verify-panel";

// Loaded only when the operator reaches the map-fields step, so the validator + its
// `@playa-os/db/schema` dependency stay out of the migration page's initial (connect-step) bundle.
const MapFieldsPanel = dynamic(() => import("./map-fields-panel").then((m) => m.MapFieldsPanel), {
  loading: () => (
    <Card title="Map fields" className="shadow-sm">
      <p className="text-base-content/60 text-sm">Loading…</p>
    </Card>
  ),
});

interface StepPanelProps {
  index: number;
  connectAction: ConnectMigrationSourceAction;
  schemaAction: GetSourceSchemaAction;
  executeUrl: string;
  orgName: string;
  finalizeActions?: FinalizeYearsActions;
  recordOrigin?: RecordOrigin;
}

/**
 * Renders the active step. "connect", "map-fields", "inspect", and "execute" are implemented; the
 * remaining steps still show the shell placeholder until their slices land.
 */
export function StepPanel({
  index,
  connectAction,
  schemaAction,
  executeUrl,
  orgName,
  finalizeActions,
  recordOrigin,
}: StepPanelProps) {
  const step = STEPS[index];
  if (!step) return null;

  if (step.id === "connect") {
    return <ConnectPanel connectAction={connectAction} />;
  }
  if (step.id === "map-fields") {
    return <MapFieldsPanel schemaAction={schemaAction} />;
  }
  if (step.id === "inspect") {
    return <InspectPanel />;
  }
  if (step.id === "execute") {
    return <ExecutePanel executeUrl={executeUrl} recordOrigin={recordOrigin} />;
  }
  if (step.id === "verify") {
    return <VerifyPanel orgName={orgName} finalizeActions={finalizeActions} />;
  }

  return (
    <Card title={step.label} className="shadow-sm">
      <p className="text-base-content/70">{step.description}</p>
      <p className="mt-3 text-base-content/50 text-sm">
        This step’s data flow lands in a later slice. Continue to move through the wizard.
      </p>
    </Card>
  );
}
