import type { PlanLimitAlertProps } from "@playaos/ui";
import { PlanLimitAlert as HeadlessPlanLimitAlert } from "@playaos/ui";

import { cn } from "./lib/cn.js";

export type { PlanLimitAlertProps };

export function PlanLimitAlert({ className, ...props }: PlanLimitAlertProps) {
  return (
    <HeadlessPlanLimitAlert
      className={cn(
        "rounded-lg border border-amber-200 bg-amber-50 p-4 text-amber-800 text-sm [&_a:hover]:text-amber-900 [&_a]:font-medium [&_a]:underline [&_a]:underline-offset-4",
        className,
      )}
      {...props}
    />
  );
}
