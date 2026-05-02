import { Field as DefaultField, type FieldProps } from "@playaos/ui-default";

import { cn } from "./lib/cn.js";

export type { FieldProps } from "@playaos/ui-default";

/**
 * PlayaOS-branded field. Overrides error message color to the brand
 * destructive token rather than DaisyUI's `text-error` (which the consumer
 * theme could remap unexpectedly). Helper styling stays DaisyUI-default.
 */
export function Field({ messageClassName, error, ...rest }: FieldProps) {
  const brandMessage = error != null ? "text-[var(--playaos-color-destructive)]" : "";
  return <DefaultField error={error} messageClassName={cn(brandMessage, messageClassName)} {...rest} />;
}
