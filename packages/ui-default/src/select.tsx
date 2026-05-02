import { forwardRef } from "react";

import { Select as HeadlessSelect, type SelectProps } from "@playaos/ui";

import { cn } from "./lib/cn.js";

const SIZE_CLASS = {
  sm: "select-sm",
  md: "",
} as const;

export type { SelectProps, SelectSize } from "@playaos/ui";

/**
 * DaisyUI-styled select. Mirrors Input's class strategy so the two render
 * with consistent height/border in horizontal form layouts.
 */
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { selectSize = "md", className, children, ...rest },
  ref,
) {
  return (
    <HeadlessSelect
      ref={ref}
      selectSize={selectSize}
      className={cn("select select-bordered w-full bg-base-200", SIZE_CLASS[selectSize], className)}
      {...rest}
    >
      {children}
    </HeadlessSelect>
  );
});
