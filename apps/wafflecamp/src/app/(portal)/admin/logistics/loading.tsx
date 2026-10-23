import { StatCardsSkeleton, TableSkeleton } from "@/components/skeletons";

const LOGISTICS_CARD_IDS = ["card-1", "card-2", "card-3", "card-4"];
const LOGISTICS_ROW_IDS = ["row-1", "row-2", "row-3"];

export default function LogisticsLoading() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <div className="skeleton h-8 w-52 rounded" />
        <div className="skeleton h-4 w-72 rounded" />
      </div>
      <StatCardsSkeleton count={5} />
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <div className="skeleton mb-4 h-5 w-56 rounded" />
          <TableSkeleton rows={8} cols={7} />
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        {LOGISTICS_CARD_IDS.map((cardId) => (
          <div key={cardId} className="card bg-base-100 shadow">
            <div className="card-body">
              <div className="skeleton mb-4 h-5 w-40 rounded" />
              <div className="space-y-3">
                {LOGISTICS_ROW_IDS.map((rowId) => (
                  <div key={`${cardId}-${rowId}`} className="skeleton h-12 w-full rounded-lg" />
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
