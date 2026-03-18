import Link from "next/link";

// TODO: Fetch org details + stats from API
// TODO: Show member count, plan, quick actions, portal link

interface OrgDashboardProps {
  params: Promise<{ orgId: string }>;
}

export default async function OrgDashboardPage({ params }: OrgDashboardProps) {
  const { orgId } = await params;

  // TODO: const org = await api.orgs.get(orgId);
  // TODO: const stats = await api.orgs.getStats(orgId);

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="font-bold text-2xl">Organization Dashboard</h1>
          <p className="text-base-content/60 text-sm">Org ID: {orgId}</p>
        </div>
        <div className="flex gap-2">
          <Link href={`/orgs/${orgId}/settings`} className="btn btn-ghost btn-sm">
            Settings
          </Link>
          <Link href={`/orgs/${orgId}/integrations`} className="btn btn-ghost btn-sm">
            Integrations
          </Link>
        </div>
      </div>

      {/* TODO: Replace with real stats from API */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="card bg-base-100 shadow-sm">
          <div className="card-body">
            <h2 className="text-base-content/60 text-sm">Members</h2>
            <p className="font-bold text-3xl">--</p>
          </div>
        </div>
        <div className="card bg-base-100 shadow-sm">
          <div className="card-body">
            <h2 className="text-base-content/60 text-sm">Plan</h2>
            <p className="font-bold text-3xl">--</p>
          </div>
        </div>
        <div className="card bg-base-100 shadow-sm">
          <div className="card-body">
            <h2 className="text-base-content/60 text-sm">Portal</h2>
            {/* TODO: Link to {slug}.playaos.app */}
            {/* biome-ignore lint/a11y/useValidAnchor: placeholder until portal URL is available */}
            <a className="link" href="#" target="_blank" rel="noopener noreferrer">
              Open Portal
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
