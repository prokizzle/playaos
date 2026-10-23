import type { PackTransportType } from "./actions";

export const PACKABLE_STATUSES = ["have", "need"] as const;

export const PRIORITY_BADGES: Record<string, { label: string; className: string }> = {
  must: { label: "Must", className: "badge-error" },
  nice: { label: "Nice", className: "badge-warning" },
  optional: { label: "Optional", className: "badge-ghost" },
};

export const TRANSPORT_BADGES: Record<PackTransportType, { label: string; className: string }> = {
  shipping: { label: "Shipping", className: "badge-info" },
  carrying: { label: "Carrying", className: "badge-success" },
  container: { label: "Container", className: "badge-warning" },
};
