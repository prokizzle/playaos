import { formatPlan, getPlanTone, normalizePlan, type PlanBadgeProps } from "@playaos/ui";

import { Badge } from "./badge.js";

export type { PlanBadgeProps } from "@playaos/ui";

export function PlanBadge({ plan, size = "sm", ...props }: PlanBadgeProps) {
  const normalizedPlan = normalizePlan(plan);

  return (
    <Badge data-plan={normalizedPlan} tone={getPlanTone(normalizedPlan)} size={size} {...props}>
      {formatPlan(normalizedPlan)}
    </Badge>
  );
}
