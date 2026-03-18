import Link from "next/link";

// TODO: Fetch organizations list from API
// TODO: Add search/filter, pagination

export default async function OrgsPage() {
  // TODO: const orgs = await api.orgs.list();

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-y-3">
        <h1 className="font-bold text-2xl md:text-3xl">Your Organizations</h1>
        <Link className="btn btn-primary btn-sm md:btn-md" href="/orgs/new">
          Register a camp
        </Link>
      </div>

      {/* TODO: Replace with org list from API */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        <div className="col-span-full py-16 text-center text-base-content/60">
          No organizations yet.{" "}
          <Link className="link" href="/orgs/new">
            Register your camp.
          </Link>
        </div>
      </div>
    </div>
  );
}
