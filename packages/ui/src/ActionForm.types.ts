import type { ReactNode } from "react";

import type { ButtonVariant } from "./Button";

export interface ActionFormField {
  name: string;
  type: "text" | "textarea" | "select" | "checkbox" | "email" | "number" | "date";
  label: string;
  placeholder?: string;
  required?: boolean;
  rows?: number;
  options?: Array<{ value: string; label: string }>;
  message?: string;
}

export interface ActionFormState {
  ok: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
}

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
