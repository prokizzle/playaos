import type { JSX } from "react";

import type { PackingStatus } from "@/lib/contracts/packing-list";

interface PackingStatusFilterProps {
  value: PackingStatus | "all";
  needCount: number;
  nopeCount: number;
  onChange: (value: PackingStatus | "all") => void;
}

export function PackingStatusFilter({ value, needCount, nopeCount, onChange }: PackingStatusFilterProps): JSX.Element {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        className="select select-bordered select-sm"
        value={value}
        onChange={(event) => {
          onChange(event.target.value as PackingStatus | "all");
        }}
      >
        <option value="all">All statuses</option>
        <option value="review">Review</option>
        <option value="camp_has">Camp Has</option>
        <option value="have">Have</option>
        <option value="need">Need ({needCount})</option>
        <option value="nope">Nope ({nopeCount})</option>
        <option value="packed">Packed</option>
      </select>
    </div>
  );
}
