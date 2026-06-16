export function HeroSkeleton() {
  return (
    <div className="animate-pulse">
      <div className="overflow-hidden rounded-xl bg-base-200 p-6">
        <div className="space-y-3">
          <div className="h-8 w-64 rounded bg-base-300" />
          <div className="h-4 w-40 rounded bg-base-300" />
          <div className="flex gap-2 pt-2">
            <div className="h-10 w-28 rounded bg-base-300" />
            <div className="h-10 w-28 rounded bg-base-300" />
          </div>
        </div>
      </div>
    </div>
  );
}
