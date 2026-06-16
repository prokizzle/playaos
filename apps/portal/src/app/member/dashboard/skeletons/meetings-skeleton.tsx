export function MeetingsSkeleton() {
  return (
    <div className="animate-pulse space-y-4">
      <div className="h-6 w-48 rounded bg-base-200" />
      <div className="space-y-3">
        {Array.from({ length: 2 }).map((_, i) => (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: skeleton placeholder, no stable identity
            key={`meeting-skeleton-${i}`}
            className="flex items-center justify-between rounded-lg border border-base-300 p-4"
          >
            <div className="space-y-2">
              <div className="h-5 w-40 rounded bg-base-200" />
              <div className="h-4 w-28 rounded bg-base-200" />
            </div>
            <div className="h-8 w-20 rounded bg-base-200" />
          </div>
        ))}
      </div>
    </div>
  );
}
