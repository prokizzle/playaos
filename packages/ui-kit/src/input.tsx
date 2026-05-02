import { forwardRef } from "react";

import { Input as DefaultInput, type InputProps } from "@playaos/ui-default";

import { cn } from "./lib/cn.js";

export type { InputProps, InputSize } from "@playaos/ui-default";

/**
 * PlayaOS-branded input. The default layer already applies DaisyUI's
 * `input input-bordered bg-base-200` which inherits the consumer's theme;
 * brand override only kicks in on keyboard focus (`focus-visible`) to use
 * the PlayaOS ring color. Mouse-click focus does NOT trigger the ring —
 * matches WCAG focus-indication guidance and avoids the "ring on click"
 * pattern that fights modern browser defaults.
 */
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ className, ...rest }, ref) {
  return (
    <DefaultInput
      ref={ref}
      className={cn(
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--playaos-color-ring)] focus-visible:ring-offset-1",
        className,
      )}
      {...rest}
    />
  );
});
