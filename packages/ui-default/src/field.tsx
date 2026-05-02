import { type FieldProps, Field as HeadlessField } from "@playaos/ui";

import { cn } from "./lib/cn.js";

export type { FieldProps } from "@playaos/ui";

/**
 * DaisyUI-styled field — wraps the headless Field with `fieldset` + the
 * `fieldset-legend` label class the portal already uses. Helper text is
 * muted; error text uses the DaisyUI error token so it visually pops.
 */
export function Field({ className, legendClassName, messageClassName, error, ...rest }: FieldProps) {
  const messageColor = error != null ? "text-error" : "text-base-content/60";
  return (
    <HeadlessField
      className={cn("fieldset", className)}
      legendClassName={cn("fieldset-legend", legendClassName)}
      messageClassName={cn("text-sm mt-1", messageColor, messageClassName)}
      error={error}
      {...rest}
    />
  );
}
