import { redirect } from "next/navigation";

import { eq, inArray, sql } from "drizzle-orm";

import { PLANS, toPlanId } from "@/config/plans";
import { getPlatformUser } from "@/lib/auth/platform";
import { db } from "@/lib/drizzle";
import { organizations, profiles } from "@/lib/drizzle/schema/schema";

import { BillingPlans } from "./billing-plans";

const billingEnabled =
  Boolean(process.env.STRIPE_PRICE_CAMP_MONTHLY) &&
  Boolean(process.env.STRIPE_PRICE_CAMP_ANNUAL) &&
  Boolean(process.env.STRIPE_PRICE_NETWORK_MONTHLY) &&
  Boolean(process.env.STRIPE_PRICE_NETWORK_ANNUAL);

export default async function BillingPage() {
  const user = await getPlatformUser();

  if (!user) {
    redirect("/login");
  }

  const orgs = await db.query.organizations.findMany({
    where: eq(organizations.ownerSupabaseUserId, user.id),
    columns: { id: true, name: true, plan: true },
  });

  const currentPlan = orgs[0]?.plan ?? "free";
  const orgId = orgs[0]?.id ?? null;

  const orgIds = orgs.map((o) => o.id);
  const countRows =
    orgIds.length > 0
      ? await db.select({ count: sql<number>`count(*)` }).from(profiles).where(inArray(profiles.orgId, orgIds))
      : [];
  const totalMembers = countRows.reduce((sum, r) => sum + Number(r.count), 0);

  const plan = PLANS[toPlanId(currentPlan)];

  return (
    <div>
      <h1 className="mb-6 font-bold text-2xl">Billing</h1>

      {/* Current plan */}
      <div className="card mb-8 border border-base-300 bg-base-100 shadow-sm">
        <div className="card-body">
          <h2 className="card-title">Current Plan: {plan.name}</h2>
          <p className="text-base-content/60">{plan.description}</p>

          <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div>
              <p className="text-base-content/60 text-sm">Members</p>
              <p className="font-semibold text-lg">
                {totalMembers} / {plan.maxMembers === Infinity ? "Unlimited" : plan.maxMembers}
              </p>
            </div>
            <div>
              <p className="text-base-content/60 text-sm">Camps</p>
              <p className="font-semibold text-lg">
                {orgs.length} / {plan.maxCamps}
              </p>
            </div>
            <div>
              <p className="text-base-content/60 text-sm">Admins</p>
              <p className="font-semibold text-lg">{plan.maxAdmins === Infinity ? "Unlimited" : plan.maxAdmins}</p>
            </div>
            <div>
              <p className="text-base-content/60 text-sm">Custom Domain</p>
              <p className="font-semibold text-lg">{plan.customDomain ? "Yes" : "No"}</p>
            </div>
          </div>
        </div>
      </div>

      <h2 className="mb-4 font-semibold text-lg">Compare Plans</h2>
      <BillingPlans currentPlan={currentPlan} orgId={orgId} billingEnabled={billingEnabled} />
    </div>
  );
}
