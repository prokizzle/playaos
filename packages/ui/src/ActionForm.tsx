"use client";

import { useActionState, useId } from "react";

import type { ActionFormProps, ActionFormState } from "./ActionForm.types";
import { ActionFormFieldControl } from "./ActionFormField";
import { Button } from "./Button";
import { InlineError } from "./InlineError";

export type { ActionFormField, ActionFormProps, ActionFormResult, ActionFormState } from "./ActionForm.types";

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

  const [state, formAction, pending] = useActionState<ActionFormState, FormData>(
    async (_prev, formData): Promise<ActionFormState> => {
      try {
        const result = await action(formData);
        if (result.ok) {
          onSuccess?.();
          return { ok: true };
        }
        onError?.(result.error);
        return { ok: false, error: result.error };
      } catch (err) {
        const reason = err instanceof Error ? err.message : "Form submission failed";
        onError?.(reason);
        return { ok: false, error: reason };
      }
    },
    { ok: false },
  );

  // Map result fieldErrors into the field schema for per-field display
  const fieldErrors = (state as { fieldErrors?: Record<string, string> }).fieldErrors ?? {};

  return (
    <form action={formAction} className={className}>
      {fields.map((field) => {
        const fieldId = `${id}-${field.name}`;
        const fieldError = fieldErrors[field.name] ?? field.message;
        return <ActionFormFieldControl key={field.name} field={field} fieldId={fieldId} error={fieldError} />;
      })}

      {children}

      <Button type="submit" variant={variant} loading={pending} loadingLabel="Submitting…">
        {submitLabel}
      </Button>

      {state.error && <InlineError id={`${id}-error`} message={state.error} />}
    </form>
  );
}
