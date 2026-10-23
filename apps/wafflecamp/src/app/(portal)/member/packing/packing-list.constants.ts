import type { PackingStatus } from "@/lib/contracts/packing-list";

export const TRUNCATE_AT = 120;

export const STATUS_OPTIONS: { value: PackingStatus; label: string; color: string; border: string }[] = [
  { value: "review", label: "Review", color: "btn-secondary", border: "border-secondary" },
  { value: "camp_has", label: "Camp Has", color: "btn-info", border: "border-info" },
  { value: "have", label: "Have", color: "btn-success", border: "border-success" },
  { value: "need", label: "Need", color: "btn-warning", border: "border-warning" },
  { value: "nope", label: "Nope", color: "btn-neutral", border: "border-neutral" },
  { value: "packed", label: "Packed", color: "btn-primary", border: "border-primary" },
];

export const PRIORITY_LABELS: Record<string, { label: string; class: string }> = {
  must: { label: "Must", class: "badge-error" },
  nice: { label: "Nice", class: "badge-warning" },
  optional: { label: "Optional", class: "badge-ghost" },
  na: { label: "N/A", class: "badge-ghost" },
};
