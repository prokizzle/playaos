"use client";

import { createContext, type Dispatch, type ReactNode, useCallback, useContext, useMemo, useReducer } from "react";

import type { MappingPlan, TargetTableName } from "@/lib/migration-mapping-types";
import type { ValidationResult } from "@/lib/migration-mapping-validator";
import type { IncompleteReason, NotAttemptedReason, ProgressEvent } from "@/lib/migration-runner";
import type { ConnectionInfo, SourceTableSchema } from "@/lib/migration-types";

import { STEP_COUNT } from "./steps";

/** One target table's live status during the execute step. */
export interface ExecuteTable {
  targetTable: TargetTableName;
  sourceTable: string;
  /** `incomplete`: the table finished but left rows for a re-run (`unfinished` says which). */
  status: "pending" | "running" | "done" | "incomplete" | "error";
  read: number;
  inserted: number;
  skipped: number;
  /** Rows sent to the database that already existed there (PK conflict); counted apart from `skipped`. */
  conflicts?: number;
  /** The rows of `skipped` the importer did not attempt, by reason (held, no event or year, undated event…). */
  notAttempted?: Partial<Record<NotAttemptedReason, number>>;
  /** Sample failure message when {@link ExecuteTable.status} is `error`. */
  error?: string;
  /** Source data a finished table deliberately did not import (from the runner's table result). */
  warnings?: string[];
  /** Why an `incomplete` table left rows for a re-run (from the runner's table result). */
  unfinished?: string[];
  /** The reason codes of {@link ExecuteTable.unfinished}, as the runner's table result gives them. */
  incompleteReasons?: IncompleteReason[];
}

/** Live state of the execute step, accumulated from the runner's streamed progress events. */
export interface ExecuteState {
  /** `running` until the run finishes; `done` whether or not individual tables errored. */
  status: "running" | "done";
  tables: ExecuteTable[];
  /** Set when the whole run failed (the SSE `run_failed` event), distinct from a per-table error. */
  error?: string;
  /** The named prerequisite the run failed on, e.g. `origin_unrecorded`, when the route sent one. */
  errorReason?: string;
  /**
   * Run-level warnings from the runner's final step (e.g. imported camp years held planning), which
   * belong to no table result — a retry without a camp-year table still has to show them.
   */
  warnings?: string[];
  /** Orphan-member auth provisioning sub-phase (PLA-835): `count` to provision, `provisioned` once done. */
  authProvision?: { count: number; provisioned?: number };
}

export interface WizardState {
  /** 0-based index of the active step (0..STEP_COUNT-1). */
  currentStep: number;
  /** Indices that have been marked complete. */
  completed: ReadonlySet<number>;
  /** Source connection established in the connect step, or null until it succeeds. */
  connection: ConnectionInfo | null;
  /** Full per-column source schema fetched in the map-fields step. */
  sourceSchemas: SourceTableSchema[] | null;
  /** Source→target field-mapping plan, seeded + edited in the map-fields step. */
  mappingPlan: MappingPlan | null;
  /** Validation of {@link mappingPlan} against {@link sourceSchemas}; computed in the map-fields step. */
  validation: ValidationResult | null;
  /** Live execute-step progress, or null until the first run starts. */
  execute: ExecuteState | null;
}

export type WizardAction =
  | { type: "NEXT" }
  | { type: "BACK" }
  | { type: "GOTO"; step: number }
  | { type: "COMPLETE_CURRENT" }
  | { type: "SET_CONNECTION"; connection: ConnectionInfo }
  | { type: "SET_SOURCE_SCHEMAS"; sourceSchemas: SourceTableSchema[] }
  | { type: "SET_MAPPING_PLAN"; mappingPlan: MappingPlan }
  | { type: "SET_VALIDATION"; validation: ValidationResult }
  | { type: "APPLY_EXECUTE_EVENT"; event: ProgressEvent };

const initialState: WizardState = {
  currentStep: 0,
  completed: new Set(),
  connection: null,
  sourceSchemas: null,
  mappingPlan: null,
  validation: null,
  execute: null,
};

/** A fresh per-table row in the pending state, keyed off a run_started descriptor. */
function pendingTable(targetTable: TargetTableName, sourceTable: string): ExecuteTable {
  return { targetTable, sourceTable, status: "pending", read: 0, inserted: 0, skipped: 0 };
}

/** Replace one table (matched by source and target) in the execute state via `update`; no-op if absent. */
function updateTable(
  prev: ExecuteState | null,
  targetTable: TargetTableName,
  sourceTable: string,
  update: (table: ExecuteTable) => ExecuteTable,
): ExecuteState | null {
  if (!prev) return prev;
  return {
    ...prev,
    tables: prev.tables.map((t) => (t.targetTable === targetTable && t.sourceTable === sourceTable ? update(t) : t)),
  };
}

/**
 * Fold one streamed {@link ProgressEvent} into the execute state. `run_started` merges so a re-run of
 * just the failed tables resets only those rows back to pending (in their original positions) while
 * the already-done rows are preserved.
 */
export function applyExecuteEvent(prev: ExecuteState | null, event: ProgressEvent): ExecuteState | null {
  switch (event.type) {
    case "run_started": {
      const existing = prev?.tables ?? [];
      if (existing.length === 0) {
        return { status: "running", tables: event.tables.map((d) => pendingTable(d.targetTable, d.sourceTable)) };
      }
      const reset = new Set(event.tables.map((d) => `${d.sourceTable}->${d.targetTable}`));
      const tables = existing.map((t) =>
        reset.has(`${t.sourceTable}->${t.targetTable}`) ? pendingTable(t.targetTable, t.sourceTable) : t,
      );
      // Append any descriptor not already tracked (defensive — a re-run subset is normally a subset).
      for (const d of event.tables) {
        if (!existing.some((t) => t.targetTable === d.targetTable && t.sourceTable === d.sourceTable))
          tables.push(pendingTable(d.targetTable, d.sourceTable));
      }
      return { status: "running", tables, error: undefined };
    }
    case "auth_provision_started":
      return prev ? { ...prev, authProvision: { count: event.count } } : prev;
    case "auth_provision_done":
      return prev
        ? {
            ...prev,
            authProvision: { count: prev.authProvision?.count ?? event.provisioned, provisioned: event.provisioned },
          }
        : prev;
    case "table_started":
      return updateTable(prev, event.targetTable, event.sourceTable, (t) => ({ ...t, status: "running" }));
    case "table_done":
      return updateTable(prev, event.result.targetTable, event.result.sourceTable, () => ({
        targetTable: event.result.targetTable,
        sourceTable: event.result.sourceTable,
        // An error result arrives here only when the table's own rows were written first.
        status: event.result.status,
        ...(event.result.error ? { error: event.result.error } : {}),
        read: event.result.read,
        inserted: event.result.inserted,
        skipped: event.result.skipped,
        ...(event.result.conflicts !== undefined ? { conflicts: event.result.conflicts } : {}),
        ...(event.result.notAttempted ? { notAttempted: event.result.notAttempted } : {}),
        ...(event.result.warnings ? { warnings: event.result.warnings } : {}),
        ...(event.result.unfinished ? { unfinished: event.result.unfinished } : {}),
        ...(event.result.incompleteReasons?.length ? { incompleteReasons: event.result.incompleteReasons } : {}),
      }));
    case "table_error":
      return updateTable(prev, event.targetTable, event.sourceTable, (t) => ({
        ...t,
        status: "error",
        error: event.error,
      }));
    case "run_done": {
      const warnings = event.result.warnings?.length ? { warnings: event.result.warnings } : {};
      return prev ? { ...prev, status: "done", ...warnings } : { status: "done", tables: [], ...warnings };
    }
    case "run_failed":
      return {
        status: "done",
        tables: prev?.tables ?? [],
        error: event.error,
        ...(event.reason ? { errorReason: event.reason } : {}),
      };
  }
}

/**
 * Forward navigation into `target` is allowed only when every step between the
 * current position and the target has been completed — you can't skip ahead past
 * an incomplete step. Backward (or staying) is always allowed.
 */
function canEnter(state: WizardState, target: number): boolean {
  if (target < 0 || target >= STEP_COUNT) return false;
  if (target <= state.currentStep) return true;
  for (let i = state.currentStep; i < target; i++) {
    if (!state.completed.has(i)) return false;
  }
  return true;
}

export function wizardReducer(state: WizardState, action: WizardAction): WizardState {
  switch (action.type) {
    case "COMPLETE_CURRENT": {
      const completed = new Set(state.completed);
      completed.add(state.currentStep);
      return { ...state, completed };
    }
    case "SET_CONNECTION":
      // A new source invalidates any schema/plan/validation captured from the previous one, so the
      // map-fields step re-reads the schema instead of validating + advancing against a stale source.
      // Also drop any prior execute run — it imported from the old source, so the gate must not treat
      // it as a finished run for the new one.
      return {
        ...state,
        connection: action.connection,
        sourceSchemas: null,
        mappingPlan: null,
        validation: null,
        execute: null,
      };
    case "SET_SOURCE_SCHEMAS":
      return { ...state, sourceSchemas: action.sourceSchemas };
    case "SET_MAPPING_PLAN":
      // Editing the plan invalidates a prior run (it executed a different plan), so clear execute —
      // otherwise the gate could let the operator advance without re-running the updated plan.
      return { ...state, mappingPlan: action.mappingPlan, execute: null };
    case "SET_VALIDATION":
      return { ...state, validation: action.validation };
    case "APPLY_EXECUTE_EVENT":
      return { ...state, execute: applyExecuteEvent(state.execute, action.event) };
    case "NEXT": {
      const target = state.currentStep + 1;
      return canEnter(state, target) ? { ...state, currentStep: target } : state;
    }
    case "BACK":
      return state.currentStep > 0 ? { ...state, currentStep: state.currentStep - 1 } : state;
    case "GOTO":
      return canEnter(state, action.step) ? { ...state, currentStep: action.step } : state;
    default:
      return state;
  }
}

interface WizardContextValue {
  state: WizardState;
  dispatch: Dispatch<WizardAction>;
}

const WizardContext = createContext<WizardContextValue | null>(null);

export function MigrationWizardProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(wizardReducer, initialState);
  const value = useMemo(() => ({ state, dispatch }), [state]);
  return <WizardContext.Provider value={value}>{children}</WizardContext.Provider>;
}

export function useMigrationWizard() {
  const ctx = useContext(WizardContext);
  if (!ctx) {
    throw new Error("useMigrationWizard must be used within MigrationWizardProvider");
  }
  const { state, dispatch } = ctx;
  const completeCurrent = useCallback(() => dispatch({ type: "COMPLETE_CURRENT" }), [dispatch]);
  const next = useCallback(() => dispatch({ type: "NEXT" }), [dispatch]);
  const back = useCallback(() => dispatch({ type: "BACK" }), [dispatch]);
  const goToStep = useCallback((step: number) => dispatch({ type: "GOTO", step }), [dispatch]);
  const setConnection = useCallback(
    (connection: ConnectionInfo) => dispatch({ type: "SET_CONNECTION", connection }),
    [dispatch],
  );
  const setSourceSchemas = useCallback(
    (sourceSchemas: SourceTableSchema[]) => dispatch({ type: "SET_SOURCE_SCHEMAS", sourceSchemas }),
    [dispatch],
  );
  const setMappingPlan = useCallback(
    (mappingPlan: MappingPlan) => dispatch({ type: "SET_MAPPING_PLAN", mappingPlan }),
    [dispatch],
  );
  const setValidation = useCallback(
    (validation: ValidationResult) => dispatch({ type: "SET_VALIDATION", validation }),
    [dispatch],
  );
  const applyExecuteEvent = useCallback(
    (event: ProgressEvent) => dispatch({ type: "APPLY_EXECUTE_EVENT", event }),
    [dispatch],
  );

  return {
    currentStep: state.currentStep,
    completed: state.completed,
    connection: state.connection,
    sourceSchemas: state.sourceSchemas,
    mappingPlan: state.mappingPlan,
    validation: state.validation,
    execute: state.execute,
    isFirst: state.currentStep === 0,
    isLast: state.currentStep === STEP_COUNT - 1,
    completeCurrent,
    next,
    back,
    goToStep,
    setConnection,
    setSourceSchemas,
    setMappingPlan,
    setValidation,
    applyExecuteEvent,
  };
}
