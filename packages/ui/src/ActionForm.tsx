"use client";

import { useActionState, useId, useRef, useState } from "react";

import type { ActionFormField, ActionFormProps, ActionFormState } from "./ActionForm.types";
import { ActionFormFieldControl } from "./ActionFormField";
import { Button } from "./Button";
import { InlineError } from "./InlineError";

export type { ActionFormField, ActionFormProps, ActionFormResult, ActionFormState } from "./ActionForm.types";

function initialValues(fields: ActionFormField[]): Record<string, string | boolean> {
  return Object.fromEntries(
    fields.map((field) => [
      field.name,
      field.type === "checkbox" ? false : field.type === "select" ? (field.options?.[0]?.value ?? "") : "",
    ]),
  );
}

/**
 * Form builder from field schema + server action.
 *
 * Wraps `useActionState`, renders `Field` + appropriate input per `type`,
 * handles pending state on submit, and surfaces server-side errors
 * per-field via `message` or globally via `state.error`.
 */
export function ActionForm({
  action,
  fields,
  submitLabel = "Submit",
  children,
  variant = "primary",
  className,
  onSuccess,
  onError,
}: ActionFormProps) {
  const id = useId();
  const allowReset = useRef(true);
  const [values, setValues] = useState(() => initialValues(fields));

  const [state, formAction, pending] = useActionState<ActionFormState, FormData>(
    async (_prev, formData): Promise<ActionFormState> => {
      allowReset.current = false;
      try {
        const result = await action(formData);
        if (result.ok) {
          allowReset.current = true;
          setValues(initialValues(fields));
          onSuccess?.();
          return { ok: true };
        }
        onError?.(result.error);
        return { ok: false, error: result.error, fieldErrors: result.fieldErrors };
      } catch (err) {
        const reason = err instanceof Error ? err.message : "Form submission failed";
        onError?.(reason);
        return { ok: false, error: reason };
      }
    },
    { ok: false },
  );

  // Map result fieldErrors into the field schema for per-field display
  const fieldErrors = state.fieldErrors ?? {};

  return (
    <form
      action={formAction}
      className={className}
      onReset={(event) => {
        if (!allowReset.current) event.preventDefault();
      }}
    >
      <fieldset disabled={pending}>
        {fields.map((field) => {
          const fieldId = `${id}-${field.name}`;
          const fieldError = fieldErrors[field.name] ?? field.message;
          return (
            <ActionFormFieldControl
              key={field.name}
              field={field}
              fieldId={fieldId}
              error={fieldError}
              value={values[field.name] ?? initialValues([field])[field.name] ?? ""}
              onChange={(value) => setValues((previous) => ({ ...previous, [field.name]: value }))}
            />
          );
        })}

        {children}

        <Button type="submit" variant={variant} loading={pending} loadingLabel="Submitting…">
          {submitLabel}
        </Button>
      </fieldset>

      {state.error && <InlineError id={`${id}-error`} message={state.error} />}
    </form>
  );
}
