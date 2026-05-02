import { forwardRef } from "react";

import { Select as DefaultSelect, type SelectProps } from "@playaos/ui-default";

import { cn } from "./lib/cn.js";

export type { SelectProps, SelectSize } from "@playaos/ui-default";

/**
 * PlayaOS-branded select. Same `focus-visible` ring strategy as Input —
 * keyboard focus only, mouse-click does not trigger.
 */
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { className, children, ...rest },
  ref,
) {
  return (
    <DefaultSelect
      ref={ref}
      className={cn(
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--playaos-color-ring)] focus-visible:ring-offset-1",
        className,
      )}
      {...rest}
    >
      {children}
    </DefaultSelect>
  );
});
