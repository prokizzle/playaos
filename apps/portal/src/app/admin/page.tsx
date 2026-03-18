/**
 * Admin dashboard — overview of camp status.
 *
 * TODO: Fetch dashboard stats from API:
 * - Member count, pending applications, payment status
 * - Shelter occupancy, shift coverage
 * - Recent activity feed
 */
export default function AdminDashboardPage() {
  return (
    <div>
      <h1 className="mb-6 font-bold text-2xl">Dashboard</h1>

      {/* TODO: Stats cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title text-base-content/60 text-sm">Members</h2>
            <p className="font-bold text-3xl">--</p>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title text-base-content/60 text-sm">Applications</h2>
            <p className="font-bold text-3xl">--</p>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title text-base-content/60 text-sm">Payments</h2>
            <p className="font-bold text-3xl">--</p>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title text-base-content/60 text-sm">Shelters</h2>
            <p className="font-bold text-3xl">--</p>
          </div>
        </div>
      </div>
    </div>
  );
}
