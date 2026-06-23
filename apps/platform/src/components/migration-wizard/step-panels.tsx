"use client";

import { Card } from "@playaos/ui-kit";

import { STEPS } from "./steps";

/**
 * Placeholder panel for the active step. Each step renders its own label and
 * description; the per-step data flow (connection, mapping, execution, …) is
 * implemented in later slices — this is the shell only.
 */
export function StepPanel({ index }: { index: number }) {
  const step = STEPS[index];
  if (!step) return null;

  return (
    <Card title={step.label} className="shadow-sm">
      <p className="text-base-content/70">{step.description}</p>
      <p className="mt-3 text-base-content/50 text-sm">
        This step’s data flow lands in a later slice. Continue to move through the wizard.
      </p>
    </Card>
  );
}
