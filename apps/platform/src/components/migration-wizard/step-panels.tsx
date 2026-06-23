"use client";

import { Card } from "@playaos/ui-kit";

import type { ConnectMigrationSourceAction } from "@/lib/migration-types";

import { ConnectPanel } from "./connect-panel";
import { STEPS } from "./steps";

interface StepPanelProps {
  index: number;
  connectAction: ConnectMigrationSourceAction;
}

/**
 * Renders the active step. Step 1 ("connect") is implemented; later steps still
 * show the shell placeholder until their slices land.
 */
export function StepPanel({ index, connectAction }: StepPanelProps) {
  const step = STEPS[index];
  if (!step) return null;

  if (index === 0) {
    return <ConnectPanel connectAction={connectAction} />;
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
