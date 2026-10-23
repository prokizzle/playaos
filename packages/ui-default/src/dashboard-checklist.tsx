import {
  DashboardChecklist as HeadlessChecklist,
  type DashboardChecklistProps as HeadlessChecklistProps,
} from "@playaos/ui";
import { CheckCircle2, Circle, Clock } from "lucide-react";

import { cn } from "./lib/cn.js";

export type { DashboardChecklistItem, DashboardChecklistSection } from "@playaos/ui";
export interface DashboardChecklistProps extends HeadlessChecklistProps {
  variant?: "preparation" | "readiness" | "suggestion";
}
export function DashboardChecklist({
  variant = "preparation",
  className,
  itemClassName,
  labelClassName,
  completeClassName,
  completeDescriptionClassName,
  descriptionClassName,
  actionClassName,
  renderStatus,
  ...props
}: DashboardChecklistProps) {
  return (
    <HeadlessChecklist
      {...props}
      className={cn("divide-y divide-base-200", className)}
      itemClassName={cn(
        "flex gap-3",
        variant === "readiness" ? "items-center py-2" : "items-start py-3",
        itemClassName,
      )}
      labelClassName={cn(variant !== "readiness" && "font-medium", labelClassName)}
      completeDescriptionClassName={cn("mt-0.5 text-base-content/40 text-sm", completeDescriptionClassName)}
      completeClassName={cn("text-base-content/60 line-through", completeClassName)}
      descriptionClassName={cn("mt-0.5 text-base-content/60 text-sm", descriptionClassName)}
      actionClassName={cn(
        "btn shrink-0",
        variant === "readiness"
          ? "btn-primary btn-xs"
          : variant === "suggestion"
            ? "btn-outline btn-sm"
            : "btn-primary btn-sm",
        actionClassName,
      )}
      renderStatus={
        renderStatus ??
        ((status) =>
          status === "complete" ? (
            <CheckCircle2 className="h-5 w-5 shrink-0 text-success" />
          ) : status === "pending" ? (
            <Clock className="h-5 w-5 shrink-0 text-warning" />
          ) : (
            <Circle className="h-5 w-5 shrink-0 text-base-content/30" />
          ))
      }
    />
  );
}
