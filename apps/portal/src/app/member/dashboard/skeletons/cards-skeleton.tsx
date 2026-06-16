export function CardsSkeleton() {
  return (
    <div className="grid animate-pulse grid-cols-2 gap-3 lg:grid-cols-4">
      {Array.from({ length: 4 }).map((_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: skeleton placeholder, no stable identity
        <div key={`card-skeleton-${i}`} className="card bg-base-100 shadow-sm">
          <div className="card-body space-y-3">
            <div className="h-4 w-20 rounded bg-base-200" />
            <div className="h-8 w-32 rounded bg-base-200" />
            <div className="h-4 w-24 rounded bg-base-200" />
          </div>
        </div>
      ))}
    </div>
  );
}
