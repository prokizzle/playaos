"use client";

import type { ActionFormField } from "./ActionForm.types";
import { Checkbox } from "./Checkbox";
import { Field, fieldMessageId } from "./Field";
import { Input } from "./Input";
import { Select } from "./Select";
import { Textarea } from "./Textarea";

interface ActionFormFieldProps {
  field: ActionFormField;
  fieldId: string;
  error?: string;
  value: string | boolean;
  onChange: (value: string | boolean) => void;
}

export function ActionFormFieldControl({ field, fieldId, error, value, onChange }: ActionFormFieldProps) {
  switch (field.type) {
    case "textarea":
      return (
        <Field htmlFor={fieldId} label={field.label} error={error}>
          <Textarea
            id={fieldId}
            name={field.name}
            value={String(value)}
            onChange={(event) => onChange(event.target.value)}
            aria-invalid={!!error}
            aria-describedby={error ? fieldMessageId(fieldId) : undefined}
            placeholder={field.placeholder}
            rows={field.rows}
            required={field.required}
          />
        </Field>
      );
    case "select":
      return (
        <Field htmlFor={fieldId} label={field.label} error={error}>
          <Select
            id={fieldId}
            name={field.name}
            required={field.required}
            value={String(value)}
            onChange={(event) => onChange(event.target.value)}
            aria-invalid={!!error}
            aria-describedby={error ? fieldMessageId(fieldId) : undefined}
          >
            {field.options?.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </Select>
        </Field>
      );
    case "checkbox":
      return (
        <Checkbox
          id={fieldId}
          name={field.name}
          label={field.label}
          checked={value === true}
          onChange={(event) => onChange(event.target.checked)}
          description={error}
          aria-invalid={!!error}
          required={field.required}
          variant={error ? "error" : undefined}
        />
      );
    default:
      return (
        <Field htmlFor={fieldId} label={field.label} error={error}>
          <Input
            id={fieldId}
            name={field.name}
            value={String(value)}
            onChange={(event) => onChange(event.target.value)}
            aria-invalid={!!error}
            aria-describedby={error ? fieldMessageId(fieldId) : undefined}
            type={field.type}
            placeholder={field.placeholder}
            required={field.required}
          />
        </Field>
      );
  }
}
