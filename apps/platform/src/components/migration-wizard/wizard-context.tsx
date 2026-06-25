"use client";

import { createContext, type Dispatch, type ReactNode, useCallback, useContext, useMemo, useReducer } from "react";

import type { MappingPlan } from "@/lib/migration-mapping-types";
import type { ValidationResult } from "@/lib/migration-mapping-validator";
import type { ConnectionInfo, SourceTableSchema } from "@/lib/migration-types";

import { STEP_COUNT } from "./steps";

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
}

export type WizardAction =
  | { type: "NEXT" }
  | { type: "BACK" }
  | { type: "GOTO"; step: number }
  | { type: "COMPLETE_CURRENT" }
  | { type: "SET_CONNECTION"; connection: ConnectionInfo }
  | { type: "SET_SOURCE_SCHEMAS"; sourceSchemas: SourceTableSchema[] }
  | { type: "SET_MAPPING_PLAN"; mappingPlan: MappingPlan }
  | { type: "SET_VALIDATION"; validation: ValidationResult };

const initialState: WizardState = {
  currentStep: 0,
  completed: new Set(),
  connection: null,
  sourceSchemas: null,
  mappingPlan: null,
  validation: null,
};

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
      return { ...state, connection: action.connection, sourceSchemas: null, mappingPlan: null, validation: null };
    case "SET_SOURCE_SCHEMAS":
      return { ...state, sourceSchemas: action.sourceSchemas };
    case "SET_MAPPING_PLAN":
      return { ...state, mappingPlan: action.mappingPlan };
    case "SET_VALIDATION":
      return { ...state, validation: action.validation };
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

  return {
    currentStep: state.currentStep,
    completed: state.completed,
    connection: state.connection,
    sourceSchemas: state.sourceSchemas,
    mappingPlan: state.mappingPlan,
    validation: state.validation,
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
  };
}
