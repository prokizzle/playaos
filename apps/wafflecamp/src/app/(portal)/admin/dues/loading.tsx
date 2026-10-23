import { StatCardsSkeleton, TableSkeleton } from "@/components/skeletons";

const TAB_SKELETON_IDS = ["tab-1", "tab-2", "tab-3", "tab-4"];

export default function DuesLoading() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <div className="skeleton h-8 w-32 rounded" />
        <div className="skeleton h-4 w-80 rounded" />
      </div>
      <StatCardsSkeleton count={4} />
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <div className="skeleton mb-4 h-5 w-40 rounded" />
          <TableSkeleton rows={4} cols={5} />
        </div>
      </div>
      <div className="card bg-base-100 shadow">
        <div className="card-body border-base-300 border-b pb-0">
          <div className="flex gap-4">
            {TAB_SKELETON_IDS.map((tabId) => (
              <div key={tabId} className="skeleton h-9 w-20 rounded" />
            ))}
          </div>
        </div>
        <div className="card-body">
          <TableSkeleton rows={8} cols={4} />
        </div>
      </div>
    </div>
  );
}
