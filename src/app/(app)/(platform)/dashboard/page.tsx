import Link from "next/link";

import { Button, PlanBadge } from "@playaos/ui-kit";
import { eq, inArray, sql } from "drizzle-orm";
import { ExternalLink, Plus, Settings } from "lucide-react";

import { getPlatformUser } from "@/lib/auth/platform";
import { db } from "@/lib/drizzle";
import { organizations, profiles } from "@/lib/drizzle/schema/schema";

const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";

export default async function ConsoleDashboardPage() {
  const user = await getPlatformUser();

  const orgs = user
    ? await db.query.organizations.findMany({
        where: eq(organizations.ownerSupabaseUserId, user.id),
      })
    : [];

  // Get member counts per org (single query)
  const orgIds = orgs.map((o) => o.id);
  const countRows =
    orgIds.length > 0
      ? await db
          .select({ orgId: profiles.orgId, count: sql<number>`count(*)` })
          .from(profiles)
          .where(inArray(profiles.orgId, orgIds))
          .groupBy(profiles.orgId)
      : [];
  const memberCounts = new Map(countRows.map((r) => [r.orgId, Number(r.count)]));

  if (orgs.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <h1 className="mb-2 font-bold text-3xl">Welcome to Playa OS</h1>
        <p className="mb-8 max-w-md text-base-content/60">
          Create your first camp to get started. Set up membership, shifts, payments, and more.
        </p>
        <Button asChild className="cursor-pointer">
          <Link href="/orgs/new">
            <Plus className="h-5 w-5" />
            Create your first camp
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="font-bold text-2xl">Dashboard</h1>
        <Button asChild size="sm" className="cursor-pointer">
          <Link href="/orgs/new">
            <Plus className="h-4 w-4" />
            New Camp
          </Link>
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {orgs.map((org) => (
          <div key={org.id} className="card border border-base-300 bg-base-100 shadow-sm">
            <div className="card-body">
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="card-title text-lg">{org.name}</h2>
                  <p className="text-base-content/60 text-sm">
                    {org.slug}.{BASE_DOMAIN}
                  </p>
                </div>
                <PlanBadge plan={org.plan} />
              </div>

              <div className="mt-4 flex gap-4 text-sm">
                <div>
                  <span className="font-semibold text-lg">{memberCounts.get(org.id) ?? 0}</span>
                  <span className="ml-1 text-base-content/60">members</span>
                </div>
              </div>

              <div className="card-actions mt-4 justify-end">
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
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
