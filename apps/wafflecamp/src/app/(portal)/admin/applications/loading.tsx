import { TableSkeleton } from "@/components/skeletons";

export default function ApplicationsLoading() {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="skeleton h-8 w-40 rounded" />
          <div className="skeleton h-4 w-64 rounded" />
        </div>
        <div className="skeleton h-10 w-24 rounded" />
      </div>
      <div className="card bg-base-100 shadow">
        <div className="border-base-300 border-b bg-base-200/50 p-4">
          <div className="flex flex-wrap gap-4">
            <div className="skeleton h-8 w-48 rounded" />
            <div className="skeleton h-8 w-32 rounded" />
            <div className="skeleton h-8 w-32 rounded" />
          </div>
        </div>
        <TableSkeleton rows={10} cols={5} />
      </div>
    </div>
  );
}
