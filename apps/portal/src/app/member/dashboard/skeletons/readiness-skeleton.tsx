export function ReadinessSkeleton() {
  return (
    <div className="animate-pulse space-y-6">
      <div className="card bg-base-100 shadow-sm">
        <div className="card-body space-y-3">
          <div className="h-6 w-48 rounded bg-base-200" />
          <div className="space-y-2">
            {Array.from({ length: 4 }).map((_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: skeleton placeholder, no stable identity
              <div key={`readiness-skeleton-${i}`} className="flex items-center gap-3">
                <div className="h-5 w-5 rounded-full bg-base-200" />
                <div className="h-4 w-48 rounded bg-base-200" />
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="card bg-base-100 shadow-sm">
        <div className="card-body space-y-3">
          <div className="h-6 w-40 rounded bg-base-200" />
          <div className="h-4 w-64 rounded bg-base-200" />
          <div className="h-10 rounded bg-base-200" />
        </div>
      </div>
    </div>
  );
}
