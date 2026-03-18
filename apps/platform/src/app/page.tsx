import Link from "next/link";

// TODO: Fetch user's organizations from API and display dashboard cards
// TODO: Show member counts, plan badges, quick actions per org

export default async function DashboardPage() {
  // TODO: const orgs = await api.orgs.list();

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="font-bold text-2xl">Dashboard</h1>
        <Link href="/orgs/new" className="btn btn-primary btn-sm">
          + New Camp
        </Link>
      </div>

      {/* TODO: Replace with org cards fetched from API */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        <div className="col-span-full py-16 text-center text-base-content/60">
          <p className="mb-4">Loading organizations from API...</p>
          <Link href="/orgs/new" className="link">
            Register your first camp
          </Link>
        </div>
      </div>
    </div>
  );
}
