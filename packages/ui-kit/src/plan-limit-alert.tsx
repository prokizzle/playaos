import type { PlanLimitAlertProps } from "@playaos/ui-default";
import { PlanLimitAlert as DefaultPlanLimitAlert } from "@playaos/ui-default";

import { cn } from "./lib/cn.js";

export type { PlanLimitAlertProps };

export function PlanLimitAlert({ className, ...props }: PlanLimitAlertProps) {
  return (
    <DefaultPlanLimitAlert
      className={cn(
        "border-[var(--playaos-color-primary)] bg-[var(--playaos-color-accent)] text-[var(--playaos-color-accent-foreground)]",
        "[&_a:hover]:text-[var(--playaos-color-primary-hover)] [&_a]:text-[var(--playaos-color-primary)]",
        className,
      )}
      {...props}
    />
  );
}
