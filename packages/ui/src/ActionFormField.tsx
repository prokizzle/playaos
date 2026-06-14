"use client";

import type { ActionFormField } from "./ActionForm.types";
import { Checkbox } from "./Checkbox";
import { Field } from "./Field";
import { Input } from "./Input";
import { Select } from "./Select";
import { Textarea } from "./Textarea";

interface ActionFormFieldProps {
  field: ActionFormField;
  fieldId: string;
  error?: string;
}

export function ActionFormFieldControl({ field, fieldId, error }: ActionFormFieldProps) {
  switch (field.type) {
    case "textarea":
      return (
        <Field htmlFor={fieldId} label={field.label} error={error}>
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
        <Field htmlFor={fieldId} label={field.label} error={error}>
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
      return (
        <Checkbox
          id={fieldId}
          name={field.name}
          label={field.label}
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
            type={field.type}
            placeholder={field.placeholder}
            required={field.required}
          />
        </Field>
      );
  }
}
