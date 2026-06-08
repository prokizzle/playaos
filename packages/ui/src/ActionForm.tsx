"use client";

import { type ReactNode, useActionState, useId } from "react";

import { Button, type ButtonVariant } from "./Button";
import { Checkbox } from "./Checkbox";
import { Field } from "./Field";
import { InlineError } from "./InlineError";
import { Input } from "./Input";
import { Select } from "./Select";
import { Textarea } from "./Textarea";

export interface ActionFormField {
  name: string;
  type: "text" | "textarea" | "select" | "checkbox" | "email" | "number" | "date";
  label: string;
  placeholder?: string;
  required?: boolean;
  rows?: number;
  options?: Array<{ value: string; label: string }>;
  /** Error surfaced per-field from Zod/server validation */
  message?: string;
}

export interface ActionFormState {
  ok: boolean;
  error?: string;
}

/** Return type from the server action — consumer populates fieldErrors on validation failure. */
export type ActionFormResult = { ok: true } | { ok: false; error: string; fieldErrors?: Record<string, string> };

export interface ActionFormProps {
  action: (payload: FormData) => ActionFormResult | Promise<ActionFormResult>;
  fields: ActionFormField[];
  submitLabel?: string;
  children?: ReactNode;
  variant?: ButtonVariant;
  className?: string;
  onSuccess?: () => void;
  onError?: (reason: string) => void;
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

        switch (field.type) {
          case "textarea":
            return (
              <Field key={field.name} htmlFor={fieldId} label={field.label} error={fieldError}>
                <Textarea
                  id={fieldId}
                  name={field.name}
                  placeholder={field.placeholder}
                  rows={field.rows}
                  required={field.required}
                />
              </Field>
            );
          case "select":
            return (
              <Field key={field.name} htmlFor={fieldId} label={field.label} error={fieldError}>
                <Select id={fieldId} name={field.name} required={field.required}>
                  {field.options?.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
              </Field>
            );
          case "checkbox":
            // Checkbox has its own label — don't duplicate via Field.
            return (
              <Checkbox key={field.name} id={fieldId} name={field.name} label={field.label} required={field.required} />
            );
          default:
            return (
              <Field key={field.name} htmlFor={fieldId} label={field.label} error={fieldError}>
                <Input
                  id={fieldId}
                  name={field.name}
                  type={field.type}
                  placeholder={field.placeholder}
                  required={field.required}
                />
              </Field>
            );
        }
      })}

      {children}

      <Button type="submit" variant={variant} loading={pending} loadingLabel="Submitting…">
        {submitLabel}
      </Button>

      {state.error && <InlineError id={`${id}-error`} message={state.error} />}
    </form>
  );
}
