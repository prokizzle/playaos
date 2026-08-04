import type { JSX } from "react";

import { getShiftCoverageStatus } from "@playa-os/portal-data/shifts/utils";

export function StatusBadge({ count, max }: { count: number; max: number }): JSX.Element {
  const { status } = getShiftCoverageStatus(count, max);
  const styles = {
    understaffed: count === 0 ? "badge-error" : "badge-warning",
    full: "badge-success",
    overstaffed: "badge-info",
  };
  const labels = {
    understaffed: count === 0 ? "Empty" : "Partial",
    full: "Full",
    overstaffed: "Over",
  };
  return <span className={`badge badge-sm ${styles[status]}`}>{labels[status]}</span>;
}
