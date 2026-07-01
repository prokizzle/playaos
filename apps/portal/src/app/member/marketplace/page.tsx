import Link from "next/link";

import { listCampListings } from "@playa-os/db";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { Card, PlanLimitAlert } from "@playaos/ui-kit";

interface MarketplacePageProps {
  searchParams: Promise<{ category?: string; q?: string }>;
}

const CATEGORY_LABELS: Record<string, string> = {
  for_sale: "For sale",
  free: "Free",
  wanted: "Wanted",
  services: "Services",
  gigs: "Gigs",
  housing: "Housing",
  lost_found: "Lost & found",
  rides: "Rides",
  community: "Community",
  missed_connections: "Missed connections",
};

/** Duck-typed plan-limit check (avoids cross-package instanceof); reads the error's fields. */
function asPlanLimit(err: unknown): { maxAllowed: number; planName: string } | null {
  if (typeof err === "object" && err !== null && (err as { code?: string }).code === "PLAN_LIMIT") {
    const e = err as { maxAllowed?: number; planName?: string };
    return { maxAllowed: e.maxAllowed ?? 0, planName: e.planName ?? "Free" };
  }
  return null;
}

export default async function MemberMarketplacePage({ searchParams }: MarketplacePageProps) {
  const { orgId, supabaseUserId, role } = await requireOrgContext();
  const { category, q } = await searchParams;

  try {
    const listings = await listCampListings({ supabaseUserId, orgId }, { category, query: q });

    return (
      <div className="container space-y-6 py-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="font-bold text-3xl">Camp Marketplace</h1>
            <p className="text-base-content/60">Members-only listings for your camp.</p>
          </div>
          <Link href="/member/marketplace/new" className="btn btn-primary btn-sm">
            Post a listing
          </Link>
        </div>

        {listings.length === 0 ? (
          <Card>
            <p className="text-base-content/60">No listings yet — be the first to post one.</p>
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {listings.map((listing) => (
              <Card key={listing.id} title={listing.title}>
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="badge badge-primary badge-sm">
                      {CATEGORY_LABELS[listing.category] ?? listing.category}
                    </span>
                    {listing.price != null && <span className="font-semibold">${listing.price}</span>}
                  </div>
                  <p className="line-clamp-3 text-base-content/80 text-sm">{listing.body}</p>
                  {listing.location && <p className="text-base-content/60 text-xs">{listing.location}</p>}
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    );
  } catch (err) {
    const planLimit = asPlanLimit(err);
    if (planLimit) {
      return (
        <div className="mx-auto max-w-3xl space-y-6 py-6">
          <div>
            <h1 className="font-bold text-3xl">Camp Marketplace</h1>
            <p className="text-base-content/60">A private, members-only marketplace for your camp.</p>
          </div>
          <PlanLimitAlert
            noun="camp marketplace"
            maxAllowed={planLimit.maxAllowed}
            planName={planLimit.planName}
            isSuperAdmin={role === "super_admin"}
          />
        </div>
      );
    }
    throw err;
  }
}
