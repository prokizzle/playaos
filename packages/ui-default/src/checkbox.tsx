import { forwardRef } from "react";

import { type CheckboxProps, type CheckboxSize, type CheckboxVariant, Checkbox as HeadlessCheckbox } from "@playaos/ui";

import { cn } from "./lib/cn.js";

const SIZE_CLASS: Record<CheckboxSize, string> = {
  sm: "checkbox-sm",
  md: "",
  lg: "checkbox-lg",
};

const VARIANT_CLASS: Record<CheckboxVariant, string> = {
  default: "",
  warning: "checkbox-warning",
  success: "checkbox-success",
  error: "checkbox-error",
};

export type { CheckboxProps, CheckboxSize, CheckboxVariant } from "@playaos/ui";

/**
 * DaisyUI-styled checkbox. Default base classes match the existing portal
 * pattern — `<fieldset>` + `<label className="flex cursor-pointer items-center gap-2">`
 * + `<input className="checkbox">`. Slot classNames compose after defaults
 * via tailwind-merge, so consumers can fine-tune any slot without losing
 * the base layout.
 *
 * Description text inherits the `text-base-content/60 text-sm` treatment
 * used elsewhere in the kit (Card subtitle, Field error/helper).
 */
export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  {
    size = "md",
    variant = "default",
    wrapperClassName,
    labelClassName,
    textClassName,
    descriptionClassName,
    className,
    ...rest
  },
  ref,
) {
  return (
    <HeadlessCheckbox
      ref={ref}
      size={size}
      variant={variant}
      wrapperClassName={cn("fieldset", wrapperClassName)}
      labelClassName={cn("flex cursor-pointer items-center gap-2", labelClassName)}
      textClassName={textClassName}
      descriptionClassName={cn("text-base-content/60 text-sm", descriptionClassName)}
      className={cn("checkbox", SIZE_CLASS[size], VARIANT_CLASS[variant], className)}
      {...rest}
    />
  );
});
