import type { JSX } from "react";

import { PRIORITY_BADGES } from "../pack-organizer.constants";

interface PriorityBadgeProps {
  priority: string | null;
}

export const PriorityBadge = ({ priority }: PriorityBadgeProps): JSX.Element | null => {
  if (!priority || !PRIORITY_BADGES[priority]) return null;

  const badge = PRIORITY_BADGES[priority];
  return <span className={`badge badge-sm ${badge.className}`}>{badge.label}</span>;
};
