import Link from "next/link";

import { Button, PageHeader, StatCard } from "@playaos/ui-kit";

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
      <PageHeader
        title="Organization Dashboard"
        subtitle={`Org ID: ${orgId}`}
        className="mb-6"
        actions={
          <>
            <Button asChild variant="ghost" size="sm">
              <Link href={`/orgs/${orgId}/admins`}>Admins</Link>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link href={`/orgs/${orgId}/settings`}>Settings</Link>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link href={`/orgs/${orgId}/integrations`}>Integrations</Link>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link href={`/orgs/${orgId}/developer`}>Developer</Link>
            </Button>
          </>
        }
      />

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
