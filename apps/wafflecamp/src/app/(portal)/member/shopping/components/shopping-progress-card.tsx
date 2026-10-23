import type { JSX } from "react";

import type { ShoppingStats } from "../shopping-list.selectors";

interface ShoppingProgressCardProps {
  stats: ShoppingStats;
  progress: number;
}

export function ShoppingProgressCard({ stats, progress }: ShoppingProgressCardProps): JSX.Element {
  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body">
        <div className="flex items-center justify-between">
          <h2 className="card-title">Progress</h2>
          <span className="font-bold text-2xl tabular-nums">
            {stats.acquiredCount} of {stats.totalCount} acquired
          </span>
        </div>
        <progress className="progress progress-primary w-full" value={progress} max="100" />
        <div className="mt-2 flex flex-wrap gap-2 text-sm tabular-nums">
          {stats.acquiredCount > 0 && <span className="badge badge-success">{stats.acquiredCount} acquired</span>}
          {stats.mustCount > 0 && <span className="badge badge-error">{stats.mustCount} Must</span>}
          {stats.niceCount > 0 && <span className="badge badge-warning">{stats.niceCount} Nice</span>}
          {stats.optionalCount > 0 && <span className="badge badge-ghost">{stats.optionalCount} Optional</span>}
        </div>
      </div>
    </div>
  );
}
