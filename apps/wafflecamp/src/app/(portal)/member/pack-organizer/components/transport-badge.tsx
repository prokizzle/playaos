import type { JSX } from "react";

import type { PackTransportType } from "../actions";
import { TRANSPORT_BADGES } from "../pack-organizer.constants";

interface TransportBadgeProps {
  transportType: PackTransportType | string;
  size?: "sm" | "md";
}

export const TransportBadge = ({ transportType, size = "sm" }: TransportBadgeProps): JSX.Element | null => {
  const badge = TRANSPORT_BADGES[transportType as PackTransportType];
  if (!badge) return null;

  const sizeClass = size === "sm" ? "badge-sm" : "";
  return <span className={`badge ${sizeClass} ${badge.className}`.trim()}>{badge.label}</span>;
};
