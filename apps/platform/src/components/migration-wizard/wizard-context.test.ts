import { describe, expect, it } from "vitest";

import type { MappingPlan } from "@/lib/migration-mapping-types";
import type { ProgressEvent, TableResult } from "@/lib/migration-runner";

import { applyExecuteEvent, type ExecuteState, type WizardState, wizardReducer } from "./wizard-context";

const initial: WizardState = {
  currentStep: 0,
  completed: new Set(),
  connection: null,
  sourceSchemas: null,
  mappingPlan: null,
  validation: null,
  execute: null,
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
    // A prior source had already produced a schema + plan + validation + a finished execute run.
    const stale: WizardState = {
      ...initial,
      sourceSchemas: [{ name: "old", columns: [] }],
      mappingPlan: { version: 1, sourceProfile: "custom", unmappedSourcePolicy: "warn", tables: [] },
      validation: { errors: [], warnings: [] },
      execute: { status: "done", tables: [] },
    };
    const result = wizardReducer(stale, { type: "SET_CONNECTION", connection });
    expect(result.connection).toEqual(connection);
    expect(result.sourceSchemas).toBeNull();
    expect(result.mappingPlan).toBeNull();
    expect(result.validation).toBeNull();
    // The prior run imported from the old source — it must not survive a reconnect.
    expect(result.execute).toBeNull();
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

  it("SET_MAPPING_PLAN clears a stale execute run (the plan changed)", () => {
    const withRun: WizardState = { ...initial, execute: { status: "done", tables: [] } };
    const mappingPlan: MappingPlan = { version: 1, sourceProfile: "custom", unmappedSourcePolicy: "warn", tables: [] };
    const result = wizardReducer(withRun, { type: "SET_MAPPING_PLAN", mappingPlan });
    expect(result.execute).toBeNull();
  });

  it("APPLY_EXECUTE_EVENT folds a streamed event into execute state", () => {
    const result = wizardReducer(initial, {
      type: "APPLY_EXECUTE_EVENT",
      event: { type: "run_started", tables: [{ targetTable: "profiles", sourceTable: "members" }] },
    });
    expect(result.execute?.status).toBe("running");
    expect(result.execute?.tables[0]).toMatchObject({ targetTable: "profiles", status: "pending" });
  });
});

const doneResult = (targetTable: TableResult["targetTable"], sourceTable: string, inserted: number): TableResult => ({
  targetTable,
  sourceTable,
  read: inserted,
  inserted,
  skipped: 0,
  status: "done",
});

describe("applyExecuteEvent", () => {
  it("tracks shared-target sources independently through completion, errors, and reruns", () => {
    const member = { targetTable: "packing_item_status" as const, sourceTable: "member_packing_items" };
    const custom = { targetTable: "packing_item_status" as const, sourceTable: "member_custom_packing_items" };
    let state = applyExecuteEvent(null, { type: "run_started", tables: [member, custom] });
    state = applyExecuteEvent(state, { type: "table_started", ...member });
    expect(state?.tables.map((t) => t.status)).toEqual(["running", "pending"]);
    state = applyExecuteEvent(state, {
      type: "table_done",
      result: doneResult(member.targetTable, member.sourceTable, 7),
    });
    state = applyExecuteEvent(state, { type: "table_error", ...custom, error: "custom failed" });
    expect(state?.tables.map((t) => t.status)).toEqual(["done", "error"]);
    state = applyExecuteEvent(state, { type: "run_started", tables: [custom] });
    expect(state?.tables.map((t) => t.status)).toEqual(["done", "pending"]);
    expect(state?.tables[0].inserted).toBe(7);
    expect(state?.tables[1].sourceTable).toBe(custom.sourceTable);
  });

  const started = (): ExecuteState | null =>
    applyExecuteEvent(null, {
      type: "run_started",
      tables: [
        { targetTable: "profiles", sourceTable: "members" },
        { targetTable: "payments", sourceTable: "payments" },
      ],
    });

  it("run_started seeds every table as pending", () => {
    const state = started();
    expect(state?.status).toBe("running");
    expect(state?.tables.map((t) => t.status)).toEqual(["pending", "pending"]);
  });

  it("table_started → running, table_done → done with counts", () => {
    let state = started();
    state = applyExecuteEvent(state, { type: "table_started", targetTable: "profiles", sourceTable: "members" });
    expect(state?.tables.find((t) => t.targetTable === "profiles")?.status).toBe("running");
    state = applyExecuteEvent(state, { type: "table_done", result: doneResult("profiles", "members", 5) });
    expect(state?.tables.find((t) => t.targetTable === "profiles")).toMatchObject({ status: "done", inserted: 5 });
  });

  it("table_done keeps an incomplete table's reason codes and lines", () => {
    let state = started();
    state = applyExecuteEvent(state, {
      type: "table_done",
      result: {
        ...doneResult("profiles", "members", 2),
        status: "incomplete",
        unfinished: ["1 row held"],
        incompleteReasons: ["held_year"],
      },
    });
    expect(state?.tables.find((t) => t.targetTable === "profiles")).toMatchObject({
      status: "incomplete",
      unfinished: ["1 row held"],
      incompleteReasons: ["held_year"],
    });
  });

  it("table_error records the sample message", () => {
    let state = started();
    state = applyExecuteEvent(state, {
      type: "table_error",
      targetTable: "payments",
      sourceTable: "payments",
      error: "nope",
    });
    expect(state?.tables.find((t) => t.targetTable === "payments")).toMatchObject({ status: "error", error: "nope" });
  });

  it("auth_provision_started/done fold the orphan provisioning sub-phase", () => {
    let state = started();
    state = applyExecuteEvent(state, { type: "auth_provision_started", count: 3 });
    expect(state?.authProvision).toEqual({ count: 3 });
    state = applyExecuteEvent(state, { type: "auth_provision_done", provisioned: 2 });
    expect(state?.authProvision).toEqual({ count: 3, provisioned: 2 });
  });

  it("run_done finishes the run, even with a failed table still recorded", () => {
    let state = started();
    state = applyExecuteEvent(state, {
      type: "table_error",
      targetTable: "payments",
      sourceTable: "payments",
      error: "x",
    });
    state = applyExecuteEvent(state, { type: "run_done", result: { tables: [] } });
    expect(state?.status).toBe("done");
    expect(state?.tables.find((t) => t.targetTable === "payments")?.status).toBe("error");
  });

  it("run_done keeps the run-level warnings, and the next run_started clears them", () => {
    let state = applyExecuteEvent(started(), { type: "run_done", result: { tables: [], warnings: ["held"] } });
    expect(state?.warnings).toEqual(["held"]);
    state = applyExecuteEvent(state, {
      type: "run_started",
      tables: [{ targetTable: "profiles", sourceTable: "members" }],
    });
    expect(state?.warnings).toBeUndefined();
  });

  it("a re-run resets only the failed tables to pending and keeps the done ones", () => {
    let state = started();
    state = applyExecuteEvent(state, { type: "table_done", result: doneResult("profiles", "members", 3) });
    state = applyExecuteEvent(state, {
      type: "table_error",
      targetTable: "payments",
      sourceTable: "payments",
      error: "x",
    });
    state = applyExecuteEvent(state, { type: "run_done", result: { tables: [] } });

    // Re-run just payments.
    state = applyExecuteEvent(state, {
      type: "run_started",
      tables: [{ targetTable: "payments", sourceTable: "payments" }],
    });

    expect(state?.status).toBe("running");
    expect(state?.tables.find((t) => t.targetTable === "profiles")).toMatchObject({ status: "done", inserted: 3 });
    const payments = state?.tables.find((t) => t.targetTable === "payments");
    expect(payments?.status).toBe("pending");
    expect(payments?.error).toBeUndefined();
  });

  it("run_failed marks the run done with a run-level error", () => {
    let state = started();
    const failed: ProgressEvent = { type: "run_failed", error: "boom" };
    state = applyExecuteEvent(state, failed);
    expect(state?.status).toBe("done");
    expect(state?.error).toBe("boom");
    expect(state?.errorReason).toBeUndefined();
  });

  it("run_failed keeps the prerequisite the run failed on", () => {
    const state = applyExecuteEvent(started(), {
      type: "run_failed",
      error: "unrecorded",
      reason: "origin_unrecorded",
    });
    expect(state).toMatchObject({ status: "done", error: "unrecorded", errorReason: "origin_unrecorded" });
  });
});
