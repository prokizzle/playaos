const ENGAGEMENT_BAR_IDS = ["bar-1", "bar-2", "bar-3", "bar-4"];

export default function EngagementLoading() {
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <div className="skeleton h-8 w-16 rounded" />
        <div className="space-y-2">
          <div className="skeleton h-8 w-48 rounded" />
          <div className="skeleton h-4 w-64 rounded" />
        </div>
      </div>
      <div className="card bg-base-100 shadow">
        <div className="card-body border-base-300 border-b">
          <div className="skeleton h-5 w-40 rounded" />
        </div>
        <div className="card-body space-y-4">
          {ENGAGEMENT_BAR_IDS.map((barId) => (
            <div key={barId}>
              <div className="mb-1 flex justify-between">
                <div className="skeleton h-4 w-32 rounded" />
                <div className="skeleton h-4 w-16 rounded" />
              </div>
              <div className="skeleton h-4 w-full rounded" />
            </div>
          ))}
        </div>
      </div>
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <div className="skeleton h-64 w-full rounded" />
        </div>
      </div>
    </div>
  );
}
