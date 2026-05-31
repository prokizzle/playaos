"use client";

import { type FormEvent, useEffect, useState, useTransition } from "react";

import { Button, Card, Checkbox, Field, Input } from "@playaos/ui-kit";

export interface CommitmentDef {
  id: string;
  name: string;
  displayName: string;
  description: string | null;
  dataType: "integer" | "boolean";
  minValue: number | null;
  maxValue: number | null;
}

export type CommitmentValue = number | boolean;

export interface CommitmentsFormProps {
  commitments: CommitmentDef[];
  /** commitmentId → current persisted value. Missing keys fall back to the
   *  empty/false default for the dataType. */
  initialValues: Record<string, CommitmentValue>;
  /** Server action — receives the full snapshot of every commitment's value. */
  saveAction: (values: Record<string, CommitmentValue>) => Promise<{ success: boolean; error?: string }>;
  onSaved?: () => void;
  /** Fires `true` while the save action is in flight and `false` when it
   *  settles. Lets a parent lock other controls (e.g. tier picker) so the
   *  member can't race two concurrent writes. */
  onSavingChange?: (saving: boolean) => void;
  /** `card` wraps the form in `<Card>`; `inline` renders the fields raw so
   *  the form can be embedded inside another card or section. */
  variant?: "card" | "inline";
}

type FieldState = Record<string, CommitmentValue>;

function defaultValueFor(def: CommitmentDef): CommitmentValue {
  return def.dataType === "boolean" ? false : (def.minValue ?? 0);
}

function buildInitialState(defs: CommitmentDef[], initial: Record<string, CommitmentValue>): FieldState {
  const out: FieldState = {};
  for (const def of defs) {
    if (Object.hasOwn(initial, def.id)) {
      out[def.id] = initial[def.id];
    } else {
      out[def.id] = defaultValueFor(def);
    }
  }
  return out;
}

function validateLocally(defs: CommitmentDef[], state: FieldState): string | null {
  for (const def of defs) {
    const raw = state[def.id];
    if (def.dataType === "integer") {
      if (typeof raw !== "number" || !Number.isFinite(raw) || !Number.isInteger(raw)) {
        return `${def.displayName} must be a whole number.`;
      }
      if (def.minValue !== null && raw < def.minValue) {
        return `${def.displayName} must be >= ${def.minValue}.`;
      }
      if (def.maxValue !== null && raw > def.maxValue) {
        return `${def.displayName} must be <= ${def.maxValue}.`;
      }
    } else if (typeof raw !== "boolean") {
      return `${def.displayName} must be true or false.`;
    }
  }
  return null;
}

export function CommitmentsForm({
  commitments,
  initialValues,
  saveAction,
  onSaved,
  onSavingChange,
  variant = "card",
}: CommitmentsFormProps) {
  const [values, setValues] = useState<FieldState>(() => buildInitialState(commitments, initialValues));
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  // Re-sync local state to fresh `initialValues` / `commitments` after a
  // server refresh (e.g. router.refresh() following a save elsewhere on the
  // page). Guarded by !isPending so an in-flight optimistic edit isn't lost.
  useEffect(() => {
    if (!isPending) setValues(buildInitialState(commitments, initialValues));
  }, [commitments, initialValues, isPending]);

  // Mirror the transition's pending flag out to the parent so it can lock
  // other controls (e.g. the tier picker) while a save is in flight.
  useEffect(() => {
    onSavingChange?.(isPending);
  }, [isPending, onSavingChange]);

  // While the user is mid-edit on an integer field we keep the raw string in
  // `integerDrafts` so the input doesn't snap to `minValue` the moment they
  // clear the field. On blur the draft is parsed and committed to `values`.
  const [integerDrafts, setIntegerDrafts] = useState<Record<string, string>>({});

  function setIntegerDraft(def: CommitmentDef, raw: string) {
    setIntegerDrafts((prev) => ({ ...prev, [def.id]: raw }));
  }

  function commitIntegerDraft(def: CommitmentDef) {
    setIntegerDrafts((prevDrafts) => {
      if (!(def.id in prevDrafts)) return prevDrafts;
      const raw = prevDrafts[def.id];
      setValues((prevValues) => {
        if (raw === "") return { ...prevValues, [def.id]: def.minValue ?? 0 };
        const parsed = Number(raw);
        return { ...prevValues, [def.id]: Number.isFinite(parsed) ? parsed : prevValues[def.id] };
      });
      const { [def.id]: _drop, ...rest } = prevDrafts;
      return rest;
    });
  }

  function setBooleanValue(def: CommitmentDef, checked: boolean) {
    setValues((prev) => ({ ...prev, [def.id]: checked }));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Submit may fire before a focused integer input blurs — fold any
    // uncommitted drafts into `values` first so they're not silently dropped.
    const committed: FieldState = { ...values };
    for (const def of commitments) {
      if (def.dataType !== "integer") continue;
      const draft = integerDrafts[def.id];
      if (draft === undefined) continue;
      if (draft === "") committed[def.id] = def.minValue ?? 0;
      else {
        const parsed = Number(draft);
        if (Number.isFinite(parsed)) committed[def.id] = parsed;
      }
    }
    setValues(committed);
    setIntegerDrafts({});
    const validationError = validateLocally(commitments, committed);
    if (validationError) {
      setError(validationError);
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await saveAction(committed);
      if (!result.success) {
        setError(result.error ?? "Failed to save commitments");
        return;
      }
      onSaved?.();
    });
  }

  const body = (
    <form onSubmit={handleSubmit} className="space-y-4">
      {commitments.map((def) => {
        const inputId = `commitment-${def.id}`;
        if (def.dataType === "boolean") {
          return (
            <div key={def.id}>
              <Checkbox
                id={inputId}
                label={def.displayName}
                description={def.description ?? undefined}
                checked={values[def.id] === true}
                onChange={(e) => setBooleanValue(def, e.target.checked)}
              />
            </div>
          );
        }
        const intValue = typeof values[def.id] === "number" ? (values[def.id] as number) : 0;
        const draftValue = integerDrafts[def.id];
        const inputValue = draftValue ?? String(intValue);
        return (
          <Field key={def.id} htmlFor={inputId} label={def.displayName} helper={def.description ?? undefined}>
            <Input
              id={inputId}
              type="number"
              value={inputValue}
              min={def.minValue ?? undefined}
              max={def.maxValue ?? undefined}
              step={1}
              onChange={(e) => setIntegerDraft(def, e.target.value)}
              onBlur={() => commitIntegerDraft(def)}
            />
          </Field>
        );
      })}

      {error && (
        <p role="alert" className="text-error text-sm">
          {error}
        </p>
      )}

      <div className="flex justify-end">
        <Button type="submit" loading={isPending} loadingLabel="Saving...">
          Save
        </Button>
      </div>
    </form>
  );

  if (variant === "inline") {
    return body;
  }

  return (
    <Card title="Commitments" headerVariant="uniform">
      {body}
    </Card>
  );
}
