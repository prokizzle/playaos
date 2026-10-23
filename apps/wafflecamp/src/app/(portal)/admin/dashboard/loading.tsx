import { StatCardsSkeleton } from "@/components/skeletons";

const ALERT_SKELETON_IDS = ["alert-1", "alert-2", "alert-3"];
const APPLICATION_SKELETON_IDS = ["application-1", "application-2", "application-3", "application-4", "application-5"];
const QA_SKELETON_IDS = ["qa-1", "qa-2", "qa-3", "qa-4"];

export default function DashboardLoading() {
  return (
    <div className="space-y-6">
      <div className="skeleton h-8 w-48 rounded" />
      <StatCardsSkeleton count={8} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {ALERT_SKELETON_IDS.map((alertId) => (
          <div key={alertId} className="card bg-base-100 shadow">
            <div className="card-body flex-row items-center gap-3 p-4">
              <div className="skeleton h-10 w-10 rounded-lg" />
              <div className="space-y-2">
                <div className="skeleton h-4 w-32 rounded" />
                <div className="skeleton h-3 w-20 rounded" />
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card bg-base-100 shadow">
          <div className="card-body border-base-300 border-b">
            <div className="skeleton h-5 w-28 rounded" />
          </div>
          <div className="card-body space-y-3">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={`feed-${i}`} className="skeleton h-14 w-full rounded-lg" />
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-4">
          <div className="card bg-base-100 shadow">
            <div className="card-body border-base-300 border-b">
              <div className="skeleton h-5 w-32 rounded" />
            </div>
            <div className="card-body space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={`cel-${i}`} className="skeleton h-12 w-full rounded-lg" />
              ))}
            </div>
          </div>
          <div className="card bg-base-100 shadow">
            <div className="card-body border-base-300 border-b">
              <div className="skeleton h-5 w-16 rounded" />
            </div>
            <div className="card-body space-y-5">
              {[1, 2].map((i) => (
                <div key={`goal-${i}`}>
                  <div className="mb-1 flex items-baseline justify-between">
                    <div className="skeleton h-4 w-24 rounded" />
                    <div className="skeleton h-3 w-28 rounded" />
                  </div>
                  <div className="skeleton h-2 w-full rounded" />
                  <div className="skeleton mt-0.5 h-3 w-20 rounded" />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <div className="card bg-base-100 shadow">
          <div className="card-body border-base-300 border-b">
            <div className="skeleton h-5 w-40 rounded" />
          </div>
          <div className="card-body space-y-3">
            {APPLICATION_SKELETON_IDS.map((applicationId) => (
              <div key={applicationId} className="flex items-center justify-between">
                <div className="space-y-1">
                  <div className="skeleton h-4 w-28 rounded" />
                  <div className="skeleton h-3 w-40 rounded" />
                </div>
                <div className="skeleton h-5 w-16 rounded-full" />
              </div>
            ))}
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body border-base-300 border-b">
            <div className="skeleton h-5 w-28 rounded" />
          </div>
          <div className="card-body space-y-2">
            {QA_SKELETON_IDS.map((qaId) => (
              <div key={qaId} className="skeleton h-16 w-full rounded-lg" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
