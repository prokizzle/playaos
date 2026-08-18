import { forwardRef } from "react";

import { type ButtonProps, Button as DefaultButton } from "@playaos/ui-default";

import { cn } from "./lib/cn.js";
import { buttonPress } from "./motion/variants.js";

export type { ButtonProps, ButtonSize, ButtonVariant } from "@playaos/ui-default";

/**
 * PlayaOS-branded button. Overrides the primary variant only — `ghost` and
 * `error` already use DaisyUI's semantic tokens (`btn-ghost`, `btn-error`)
 * which the consuming app's DaisyUI theme controls, so brand-specific
 * overrides there would fight the theme. The primary brand color is the
 * one place we want to be opinionated.
 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", className, ...rest },
  ref,
) {
  const brandClass =
    variant === "primary"
      ? cn(
          "border-transparent bg-[var(--playaos-color-primary)] text-[var(--playaos-color-primary-foreground)] hover:bg-[var(--playaos-color-primary-hover)]",
          buttonPress,
        )
      : "";
  return <DefaultButton ref={ref} variant={variant} className={cn(brandClass, className)} {...rest} />;
});
