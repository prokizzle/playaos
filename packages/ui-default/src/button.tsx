import { forwardRef } from "react";

import { type ButtonProps, Button as HeadlessButton } from "@playaos/ui";

import { cn } from "./lib/cn.js";

const VARIANT_CLASS = {
  primary: "btn btn-primary",
  ghost: "btn btn-ghost",
  error: "btn btn-error",
} as const;

const SIZE_CLASS = {
  sm: "btn-sm",
  md: "",
} as const;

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
  return <HeadlessButton ref={ref} className={cn(VARIANT_CLASS[variant], SIZE_CLASS[size], className)} {...rest} />;
});
