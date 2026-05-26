import Link from "next/link";

import { StatCard } from "@playaos/ui-kit";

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
        <StatCard label="Members" value="--" valueClassName="font-bold text-3xl" />
        <StatCard label="Plan" value="--" valueClassName="font-bold text-3xl" />
        <StatCard
          label="Portal"
          value={
            // TODO: Link to {slug}.playaos.app
            // biome-ignore lint/a11y/useValidAnchor: placeholder until portal URL is available
            <a className="link" href="#" target="_blank" rel="noopener noreferrer">
              Open Portal
            </a>
          }
          valueClassName="font-normal text-base"
        />
      </div>
    </div>
  );
}
