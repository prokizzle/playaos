import { forwardRef } from "react";

import { Input as HeadlessInput, type InputProps } from "@playaos/ui";

import { cn } from "./lib/cn.js";

const SIZE_CLASS = {
  sm: "input-sm",
  md: "",
} as const;

export type { InputProps, InputSize } from "@playaos/ui";

/**
 * DaisyUI-styled input. Default base classes match the portal's existing
 * pattern (`input input-bordered w-full bg-base-200`) so a drop-in
 * replacement renders pixel-identically. Override per-instance via
 * className when the layout needs a different width.
 */
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { inputSize = "md", className, ...rest },
  ref,
) {
  return (
    <HeadlessInput
      ref={ref}
      inputSize={inputSize}
      className={cn("input input-bordered w-full bg-base-200", SIZE_CLASS[inputSize], className)}
      {...rest}
    />
  );
});
