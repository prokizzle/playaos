import Link from "next/link";

import { dbAdmin, isPlatformStaff, organizations, profiles } from "@playa-os/db";
import { BASE_DOMAIN } from "@playa-os/shared";
import { Button, Card, PageHeader, PlanBadge } from "@playaos/ui-kit";
import { eq, inArray, sql } from "drizzle-orm";
import { ExternalLink, Plus, Settings } from "lucide-react";

import { CampsProvisionedNotice } from "@/components/camps-provisioned-notice";
import { requirePlatformUser } from "@/lib/platform-auth";

export const dynamic = "force-dynamic";

export default async function ConsoleDashboardPage() {
  const user = await requirePlatformUser();

  const orgs = await dbAdmin.query.organizations.findMany({
    where: eq(organizations.ownerSupabaseUserId, user.id),
  });

  // Get member counts per org (single query)
  const orgIds = orgs.map((o) => o.id);
  const countRows =
    orgIds.length > 0
      ? await dbAdmin
          .select({ orgId: profiles.orgId, count: sql<number>`count(*)` })
          .from(profiles)
          .where(inArray(profiles.orgId, orgIds))
          .groupBy(profiles.orgId)
      : [];
  const memberCounts = new Map(countRows.map((r) => [r.orgId, Number(r.count)]));

  const canCreateOrgs = await isPlatformStaff(user.id);

  if (orgs.length === 0 && !canCreateOrgs) return <CampsProvisionedNotice />;

  if (orgs.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <h1 className="mb-2 font-bold text-3xl">Welcome to PlayaOS</h1>
        <p className="mb-8 max-w-md text-base-content/60">
          Provision the first camp to get started. Set up membership, shifts, payments, and more.
        </p>
        <Button asChild className="cursor-pointer">
          <Link href="/orgs/new">
            <Plus className="h-5 w-5" />
            Provision a camp
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Dashboard"
        className="mb-6"
        actions={
          canCreateOrgs ? (
            <Button asChild size="sm" className="cursor-pointer">
              <Link href="/orgs/new">
                <Plus className="h-4 w-4" />
                New Camp
              </Link>
            </Button>
          ) : null
        }
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {orgs.map((org) => (
          <Card
            key={org.id}
            className="border border-base-300 shadow-sm"
            title={org.name}
            subtitle={`${org.slug}.${BASE_DOMAIN}`}
            actions={<PlanBadge plan={org.plan} />}
          >
            <div className="mt-4 flex gap-4 text-sm">
              <div>
                <span className="font-semibold text-lg">{memberCounts.get(org.id) ?? 0}</span>
                <span className="ml-1 text-base-content/60">members</span>
              </div>
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <Button asChild variant="ghost" size="sm" className="cursor-pointer">
                <Link href={`/orgs/${org.id}/settings`}>
                  <Settings className="h-4 w-4" />
                  Settings
                </Link>
              </Button>
              <Button asChild size="sm" className="cursor-pointer">
                <a href={`https://${org.slug}.${BASE_DOMAIN}/admin`} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="h-4 w-4" />
                  Open Portal
                </a>
              </Button>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
