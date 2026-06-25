import { describe, expect, it } from "vitest";

import type { MappingPlan } from "@/lib/migration-mapping-types";

import { type WizardState, wizardReducer } from "./wizard-context";

const initial: WizardState = {
  currentStep: 0,
  completed: new Set(),
  connection: null,
  sourceSchemas: null,
  mappingPlan: null,
  validation: null,
};

/** Walk forward `n` steps, completing each — the only legal way to advance. */
function advance(state: WizardState, n: number): WizardState {
  let s = state;
  for (let i = 0; i < n; i++) {
    s = wizardReducer(s, { type: "COMPLETE_CURRENT" });
    s = wizardReducer(s, { type: "NEXT" });
  }
  return s;
}

describe("wizardReducer", () => {
  it("does not advance NEXT past an incomplete step", () => {
    expect(wizardReducer(initial, { type: "NEXT" }).currentStep).toBe(0);
  });

  it("advances after COMPLETE_CURRENT", () => {
    expect(advance(initial, 1).currentStep).toBe(1);
  });

  it("blocks a GOTO that skips an incomplete step, but allows it once predecessors are complete", () => {
    expect(wizardReducer(initial, { type: "GOTO", step: 3 }).currentStep).toBe(0);

    const atThree = advance(initial, 3);
    expect(atThree.currentStep).toBe(3);
    // backward jumps are always allowed
    expect(wizardReducer(atThree, { type: "GOTO", step: 0 }).currentStep).toBe(0);
  });

  it("does not underflow on BACK at step 0 or overflow on NEXT at the last step", () => {
    expect(wizardReducer(initial, { type: "BACK" }).currentStep).toBe(0);

    const atLast = advance(initial, 5);
    expect(atLast.currentStep).toBe(5);
    const lastCompleted = wizardReducer(atLast, { type: "COMPLETE_CURRENT" });
    expect(wizardReducer(lastCompleted, { type: "NEXT" }).currentStep).toBe(5);
  });

  it("COMPLETE_CURRENT is immutable — it does not mutate the prior completed set", () => {
    const result = wizardReducer(initial, { type: "COMPLETE_CURRENT" });
    expect(initial.completed.has(0)).toBe(false);
    expect(result.completed.has(0)).toBe(true);
    expect(result.completed).not.toBe(initial.completed);
  });

  it("SET_CONNECTION stores the connection and clears any stale schema/plan/validation", () => {
    const connection = {
      sessionHandle: "handle",
      tables: [{ name: "profiles", count: 3 }],
      totalTableCount: 1,
      truncated: false,
    };
    // A prior source had already produced a schema + plan + validation.
    const stale: WizardState = {
      ...initial,
      sourceSchemas: [{ name: "old", columns: [] }],
      mappingPlan: { version: 1, sourceProfile: "custom", unmappedSourcePolicy: "warn", tables: [] },
      validation: { errors: [], warnings: [] },
    };
    const result = wizardReducer(stale, { type: "SET_CONNECTION", connection });
    expect(result.connection).toEqual(connection);
    expect(result.sourceSchemas).toBeNull();
    expect(result.mappingPlan).toBeNull();
    expect(result.validation).toBeNull();
    expect(result.currentStep).toBe(0);
  });

  it("SET_SOURCE_SCHEMAS and SET_MAPPING_PLAN store map-fields state without touching navigation", () => {
    const sourceSchemas = [{ name: "members", columns: [{ name: "email", type: "text", nullable: false }] }];
    const withSchemas = wizardReducer(initial, { type: "SET_SOURCE_SCHEMAS", sourceSchemas });
    expect(withSchemas.sourceSchemas).toEqual(sourceSchemas);
    expect(withSchemas.currentStep).toBe(0);

    const mappingPlan: MappingPlan = { version: 1, sourceProfile: "custom", unmappedSourcePolicy: "warn", tables: [] };
    const withPlan = wizardReducer(withSchemas, { type: "SET_MAPPING_PLAN", mappingPlan });
    expect(withPlan.mappingPlan).toEqual(mappingPlan);
    expect(withPlan.sourceSchemas).toEqual(sourceSchemas);
  });
});
