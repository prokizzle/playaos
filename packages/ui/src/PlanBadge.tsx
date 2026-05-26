import type { HTMLAttributes } from "react";

import { Badge, type BadgeSize, type BadgeTone } from "./Badge";

const PLAN_TONE = {
  free: "ghost",
  camp: "primary",
  network: "success",
} as const satisfies Record<string, BadgeTone>;

export interface PlanBadgeProps extends Omit<HTMLAttributes<HTMLSpanElement>, "children"> {
  plan: string | null | undefined;
  size?: BadgeSize;
}

export function normalizePlan(plan: string | null | undefined) {
  return plan?.trim().toLowerCase() || "free";
}

export function formatPlan(plan: string) {
  return plan
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function getPlanTone(plan: string): BadgeTone {
  return PLAN_TONE[plan as keyof typeof PLAN_TONE] ?? "neutral";
}

export function PlanBadge({ plan, size = "sm", ...rest }: PlanBadgeProps) {
  const normalizedPlan = normalizePlan(plan);

  return (
    <Badge data-plan={normalizedPlan} tone={getPlanTone(normalizedPlan)} size={size} {...rest}>
      {formatPlan(normalizedPlan)}
    </Badge>
  );
}
