export const STATUS_BADGE: Record<string, { className: string; label: string }> = {
  planning: { className: "badge-warning", label: "Upcoming" },
  active: { className: "badge-info", label: "Active" },
  finalized: { className: "badge-success", label: "Closed" },
};
