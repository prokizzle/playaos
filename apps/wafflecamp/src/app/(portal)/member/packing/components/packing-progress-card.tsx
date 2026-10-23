import type { JSX } from "react";

import type { PackingStats } from "../packing-list.selectors";

interface PackingProgressCardProps {
  progress: number;
  stats: PackingStats;
}

export function PackingProgressCard({ progress, stats }: PackingProgressCardProps): JSX.Element {
  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body">
        <div className="flex items-center justify-between">
          <h2 className="card-title">Progress</h2>
          <span className="font-bold text-2xl tabular-nums">{progress}%</span>
        </div>
        <progress className="progress progress-primary w-full" value={progress} max="100" />
        <div className="mt-2 flex flex-wrap gap-2 text-sm tabular-nums">
          <span className="badge badge-ghost">{stats.review} to review</span>
          <span className="badge badge-info">{stats.campHas} camp has</span>
          <span className="badge badge-success">{stats.have} have</span>
          <span className="badge badge-warning">{stats.need} need</span>
          <span className="badge badge-neutral">{stats.nope} nope</span>
          <span className="badge badge-primary">{stats.packed} packed</span>
        </div>
      </div>
    </div>
  );
}
