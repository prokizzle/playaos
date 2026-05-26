import { forwardRef } from "react";

import { type ButtonProps, type ButtonSize, type ButtonVariant, Button as HeadlessButton } from "@playaos/ui";

import { cn } from "./lib/cn.js";

// `satisfies Record<...>` makes a missing key a compile error so that
// adding a new variant/size to the headless type forces a class-map
// update here. `as const` alone wouldn't catch the gap.
const VARIANT_CLASS = {
  primary: "btn btn-primary",
  secondary: "btn btn-secondary",
  ghost: "btn btn-ghost",
  outline: "btn btn-outline",
  error: "btn btn-error",
  warning: "btn btn-warning",
  info: "btn btn-info",
  success: "btn btn-success",
} as const satisfies Record<ButtonVariant, string>;

const SIZE_CLASS = {
  xs: "btn-xs",
  sm: "btn-sm",
  md: "",
  lg: "btn-lg",
} as const satisfies Record<ButtonSize, string>;

export type { ButtonProps, ButtonSize, ButtonVariant } from "@playaos/ui";

/**
 * DaisyUI-styled button. Maps `variant` + `size` to `btn-*` classes and
 * forwards the rest. The headless layer handles `loading → disabled` and
 * the `loadingLabel` swap; we just contribute appearance.
 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", size = "md", className, ...rest },
  ref,
) {
  return (
    <HeadlessButton
      ref={ref}
      className={cn(VARIANT_CLASS[variant], SIZE_CLASS[size], className)}
      variant={variant}
      size={size}
      {...rest}
    />
  );
});
