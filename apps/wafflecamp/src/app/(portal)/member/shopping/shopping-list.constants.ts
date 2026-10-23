export const TRUNCATE_AT = 120;

export const PRIORITY_BADGES: Record<string, { label: string; class: string }> = {
  must: { label: "Must", class: "badge-error" },
  nice: { label: "Nice", class: "badge-warning" },
  optional: { label: "Optional", class: "badge-ghost" },
};

export const PRIORITY_SORT: Record<string, number> = {
  must: 4,
  nice: 3,
  optional: 2,
};
