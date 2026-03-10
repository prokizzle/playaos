import { auth } from "@clerk/nextjs/server";
import { eq, inArray, sql } from "drizzle-orm";
import { Check, Minus } from "lucide-react";

import { PLANS } from "@/config/plans";
import { db } from "@/lib/drizzle";
import { organizations, profiles } from "@/lib/drizzle/schema/schema";
import { cn } from "@/lib/utils";

export default async function BillingPage() {
  const { userId } = await auth();

  const orgs = userId
    ? await db.query.organizations.findMany({
        where: eq(organizations.ownerClerkUserId, userId),
        columns: { id: true, name: true, plan: true },
      })
    : [];

  const currentPlan = orgs[0]?.plan ?? "free";

  // Get total member count across all orgs (single query)
  const orgIds = orgs.map((o) => o.id);
  const countRows =
    orgIds.length > 0
      ? await db.select({ count: sql<number>`count(*)` }).from(profiles).where(inArray(profiles.orgId, orgIds))
      : [];
  const totalMembers = countRows.reduce((sum, r) => sum + Number(r.count), 0);

  const plan = PLANS[currentPlan] ?? PLANS.free;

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

      {/* Plan comparison */}
      <h2 className="mb-4 font-semibold text-lg">Compare Plans</h2>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {Object.values(PLANS).map((p) => (
          <div
            key={p.id}
            className={cn(
              "card border bg-base-100 shadow-sm",
              p.id === currentPlan ? "border-primary" : "border-base-300",
            )}
          >
            <div className="card-body">
              <h3 className="card-title">{p.name}</h3>
              <p className="text-base-content/60 text-sm">{p.description}</p>
              <p className="mt-1 font-bold text-xl">
                {p.priceMonthly === 0 ? "Free" : `$${p.priceMonthly}/mo`}
                {p.priceAnnual > 0 && (
                  <span className="ml-2 font-normal text-base-content/50 text-sm">${p.priceAnnual}/yr</span>
                )}
              </p>
              <ul className="mt-4 space-y-2 text-sm">
                <li className="flex items-center gap-2">
                  {p.memberPortal ? (
                    <Check className="h-4 w-4 text-success" />
                  ) : (
                    <Minus className="h-4 w-4 text-base-content/30" />
                  )}
                  Member portal
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-4 w-4 text-success" />
                  {p.maxMembers === Infinity ? "Unlimited" : p.maxMembers} members
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-4 w-4 text-success" />
                  {p.maxAdmins === Infinity ? "Unlimited" : p.maxAdmins} admins
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-4 w-4 text-success" />
                  {p.maxCamps} {p.maxCamps === 1 ? "camp" : "camps"}
                </li>
                <li className="flex items-center gap-2">
                  {p.customDomain ? (
                    <Check className="h-4 w-4 text-success" />
                  ) : (
                    <Minus className="h-4 w-4 text-base-content/30" />
                  )}
                  Custom domain
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-4 w-4 text-success" />
                  {p.support} support
                </li>
              </ul>
              <div className="card-actions mt-4">
                {p.id === currentPlan ? (
                  <span className="badge badge-primary">Current plan</span>
                ) : (
                  <button type="button" className="btn btn-outline btn-sm cursor-pointer" disabled>
                    {Object.keys(PLANS).indexOf(p.id) > Object.keys(PLANS).indexOf(currentPlan)
                      ? "Upgrade"
                      : "Downgrade"}
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
