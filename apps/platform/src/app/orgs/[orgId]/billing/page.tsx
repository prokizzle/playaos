import { PLANS } from "@playa-os/db/plans";
import { Card, PageHeader } from "@playaos/ui-kit";

import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

import { createBillingPortalSession, createCheckoutSession } from "./actions";
import { BillingActions, type PaidPlanOption } from "./billing-actions";
import { getOrgBilling } from "./data";

export const dynamic = "force-dynamic";

interface BillingPageProps {
  params: Promise<{ orgId: string }>;
}

const PAID_PLANS: PaidPlanOption[] = (["camp", "network"] as const).map((id) => ({
  id,
  name: PLANS[id].name,
  priceMonthly: PLANS[id].priceMonthly,
  priceAnnual: PLANS[id].priceAnnual,
}));

export default async function BillingPage({ params }: BillingPageProps) {
  const { orgId } = await params;
  const user = await requirePlatformUser();
  const org = await requireOrgAccess(orgId, user.id);
  if (!org) {
    return <div className="mx-auto max-w-2xl p-6 text-base-content/70">Organization not found.</div>;
  }

  const billing = await getOrgBilling(orgId);
  const currentPlan = billing?.plan ?? "free";

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Billing" subtitle="Manage your camp's plan and subscription." className="mb-6" />
      <div className="space-y-6">
        <Card title="Current plan" className="shadow-sm">
          <div className="flex items-center gap-3">
            <span className="badge badge-primary badge-lg capitalize">{currentPlan}</span>
            {billing?.planExpiresAt && (
              <span className="text-base-content/60 text-sm">
                Renews {new Date(billing.planExpiresAt).toLocaleDateString()}
              </span>
            )}
          </div>
        </Card>

        <Card title="Plans" className="shadow-sm">
          <BillingActions
            currentPlan={currentPlan}
            hasBillingAccount={Boolean(billing?.stripeCustomerId)}
            hasActiveSubscription={Boolean(billing?.stripeSubscriptionId)}
            paidPlans={PAID_PLANS}
            actions={{
              createCheckoutSession: createCheckoutSession.bind(null, orgId),
              createBillingPortalSession: createBillingPortalSession.bind(null, orgId),
            }}
          />
        </Card>
      </div>
    </div>
  );
}
