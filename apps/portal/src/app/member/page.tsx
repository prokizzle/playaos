/**
 * Member dashboard — personal camp status overview.
 *
 * TODO: Fetch from API:
 * - Payment status (dues paid/outstanding)
 * - Shelter assignment
 * - Upcoming shifts
 * - Onboarding checklist progress
 * - Camp announcements
 */
export default function MemberDashboardPage() {
  return (
    <div>
      <h1 className="mb-6 font-bold text-2xl">Welcome back</h1>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title">Dues</h2>
            <p className="text-base-content/60">Payment status will be loaded from the API.</p>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title">Shelter</h2>
            <p className="text-base-content/60">Shelter assignment will be loaded from the API.</p>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title">Shifts</h2>
            <p className="text-base-content/60">Upcoming shifts will be loaded from the API.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
