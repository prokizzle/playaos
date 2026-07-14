import { Card, PageHeader } from "@playaos/ui-kit";

import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

import { getOrgBilling } from "./data";

export const dynamic = "force-dynamic";

interface BillingPageProps {
  params: Promise<{ orgId: string }>;
}

export default async function BillingPage({ params }: BillingPageProps) {
  const { orgId } = await params;
  const user = await requirePlatformUser();
  const org = await requireOrgAccess(orgId, user.id);
  if (!org) {
    return <div className="mx-auto max-w-2xl p-6 text-base-content/70">Organization not found.</div>;
  }

  const billing = await getOrgBilling(orgId);

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Plan" subtitle="Every PlayaOS feature is included at no cost." className="mb-6" />
      <div className="space-y-6">
        <Card title="Your plan" className="shadow-sm">
          <div className="flex items-center gap-3">
            <span className="badge badge-primary badge-lg">Free</span>
            {billing?.planExpiresAt && (
              <span className="text-base-content/60 text-sm">
                Renews {new Date(billing.planExpiresAt).toLocaleDateString()}
              </span>
            )}
          </div>
        </Card>
        <Card title="Included" className="shadow-sm">
          <p className="text-base-content/70 text-sm">
            Member management, applications, broadcasts, custom domains, marketplace listings, and API access are
            available to every organization. There are no paid upgrades or feature caps.
          </p>
        </Card>
      </div>
    </div>
  );
}
