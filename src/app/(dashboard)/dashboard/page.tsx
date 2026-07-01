import Link from "next/link";

import { listUserCamps } from "@playa-os/db";
import { ExternalLink } from "lucide-react";

import { requirePublicAccount } from "@/lib/dashboard/require-public-account";
import { getCampPortalUrl, getMarketingAppUrl } from "@/lib/marketing/app-url";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Dashboard",
};

function DashboardCard({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <div className="card bg-base-100 shadow-sm">
      <div className="card-body gap-3">
        <h2 className="card-title text-base">{title}</h2>
        <p className="text-base-content/60 text-sm">{description}</p>
        <div className="mt-1">{children}</div>
      </div>
    </div>
  );
}

export default async function DashboardHomePage() {
  const account = await requirePublicAccount();
  const { camps, isPlatformAdmin } = await listUserCamps(account.id);

  const appUrl = getMarketingAppUrl();
  const greetingName = account.firstName || account.email || "camper";

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-semibold text-2xl text-base-content">Welcome, {greetingName}</h1>
        <p className="mt-1 text-base-content/60">Your PlayaOS home — gift-layer tools, your camps, and more.</p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <DashboardCard title="Marketplace" description="Your listings and replies from the community marketplace.">
          <Link href="/dashboard/marketplace" className="btn btn-primary btn-sm">
            My marketplace
          </Link>
        </DashboardCard>

        {camps.length > 0 ? (
          <DashboardCard title="Your camps" description="Camps you belong to. Each opens its portal in a new tab.">
            <ul className="space-y-2">
              {camps.map((camp) => {
                const portalUrl = getCampPortalUrl(camp.slug);
                if (!portalUrl) return null;
                return (
                  <li key={camp.orgId}>
                    <a
                      href={portalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 font-medium text-primary text-sm hover:underline"
                    >
                      {camp.name}
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </li>
                );
              })}
            </ul>
          </DashboardCard>
        ) : null}

        {isPlatformAdmin ? (
          <DashboardCard title="Platform console" description="Manage your organizations on the admin console.">
            <a href={appUrl} target="_blank" rel="noopener noreferrer" className="btn btn-outline btn-sm gap-1.5">
              Open platform
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </DashboardCard>
        ) : null}

        <DashboardCard title="Create a camp" description="Run a camp on PlayaOS — set it up in an afternoon.">
          <a
            href={`${appUrl}/orgs/new`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-outline btn-sm gap-1.5"
          >
            Create a camp
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </DashboardCard>

        <DashboardCard title="Packing list" description="Crowdsourced essentials + your personal packing organizer.">
          <Link href="/dashboard/packing" className="btn btn-primary btn-sm">
            Browse catalog
          </Link>
        </DashboardCard>

        <DashboardCard title="Developer" description="Personal API & MCP keys for your CLI and agents.">
          <Link href="/dashboard/developer" className="btn btn-primary btn-sm">
            Manage keys
          </Link>
        </DashboardCard>
      </div>
    </div>
  );
}
