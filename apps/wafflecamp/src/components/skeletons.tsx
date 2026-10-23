/** Reusable skeleton loading states that match common admin page layouts. */

const createSkeletonIds = (count: number, prefix: string): string[] =>
  Array.from({ length: count }, (_, index) => `${prefix}-${index + 1}`);

/** Skeleton for a table with configurable rows and columns. */
export function TableSkeleton({ rows = 5, cols = 4 }: { rows?: number; cols?: number }) {
  const colClass = (i: number) => (i === 0 ? "w-1/3" : "flex-1");
  const columnIds = createSkeletonIds(cols, "col");
  const rowIds = createSkeletonIds(rows, "row");

  return (
    <div className="overflow-hidden">
      {/* Header */}
      <div className="flex gap-4 border-base-300 border-b bg-base-200 p-3">
        {columnIds.map((columnId, index) => (
          <div key={`${columnId}-header`} className={`skeleton h-4 rounded ${colClass(index)}`} />
        ))}
      </div>
      {/* Rows */}
      {rowIds.map((rowId) => (
        <div key={rowId} className="flex items-center gap-4 border-base-200 border-b p-3">
          {columnIds.map((columnId, index) => (
            <div key={`${rowId}-${columnId}`} className={`skeleton h-4 rounded ${colClass(index)}`} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Skeleton for a stat card grid (matches the 2x2 or 4-col stat card pattern). */
export function StatCardsSkeleton({ count = 4 }: { count?: number }) {
  const statIds = createSkeletonIds(count, "stat");

  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
      {statIds.map((statId) => (
        <div key={statId} className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="skeleton mb-2 h-3 w-20 rounded" />
            <div className="skeleton h-7 w-16 rounded" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Skeleton for a card list (matches the mobile member card pattern). */
export function CardListSkeleton({ count = 5 }: { count?: number }) {
  const cardIds = createSkeletonIds(count, "card");

  return (
    <div className="space-y-2">
      {cardIds.map((cardId) => (
        <div key={cardId} className="card bg-base-100 shadow-sm">
          <div className="card-body px-4 py-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1 space-y-2">
                <div className="skeleton h-4 w-32 rounded" />
                <div className="skeleton h-3 w-48 rounded" />
              </div>
              <div className="skeleton h-8 w-8 rounded" />
            </div>
            <div className="flex gap-1.5">
              <div className="skeleton h-5 w-16 rounded-full" />
              <div className="skeleton h-5 w-14 rounded-full" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Skeleton for a full page with header + content card (generic fallback). */
export function PageSkeleton() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <div className="skeleton h-8 w-48 rounded" />
        <div className="skeleton h-4 w-72 rounded" />
      </div>
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <TableSkeleton />
        </div>
      </div>
    </div>
  );
}
