import type { JSX } from "react";

import { computeAssignmentProgress } from "../pack-organizer.selectors";

interface AssignmentProgressCardProps {
  assignedCount: number;
  totalPackableItems: number;
}

export const AssignmentProgressCard = ({
  assignedCount,
  totalPackableItems,
}: AssignmentProgressCardProps): JSX.Element => {
  const { progressPercent } = computeAssignmentProgress(assignedCount, totalPackableItems);

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body">
        <div className="flex items-center justify-between">
          <h2 className="card-title">Progress</h2>
          <span className="font-bold text-2xl tabular-nums">
            {assignedCount} of {totalPackableItems} items assigned to a bin
          </span>
        </div>
        <progress className="progress progress-primary w-full" value={progressPercent} max="100" />
      </div>
    </div>
  );
};
