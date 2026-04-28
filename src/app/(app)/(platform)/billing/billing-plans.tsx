"use client";

import { useState } from "react";

import { Check, Minus } from "lucide-react";

import { useToast } from "@/components/ui/toast";
import { PLANS } from "@/config/plans";
import { cn } from "@/lib/utils";

interface BillingPlansProps {
  currentPlan: string;
  orgId: string | null;
  billingEnabled: boolean;
}

const PAID_PLANS = new Set(["camp", "network"]);

export function BillingPlans({ currentPlan, orgId, billingEnabled }: BillingPlansProps) {
  const [billing, setBilling] = useState<"monthly" | "annual">("monthly");
  const [loading, setLoading] = useState<string | null>(null);
  const { toast } = useToast();

  const planOrder = Object.keys(PLANS);

  async function handleUpgrade(planId: string) {
    if (!orgId) return;

    setLoading(planId);
    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId, interval: billing, orgId }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast((data as { error?: string }).error ?? "Checkout failed. Please try again.", "error");
        return;
      }

      const data = await res.json();
      if (data.url) {
        window.location.href = data.url;
      }
    } catch {
      toast("Network error. Please check your connection and try again.", "error");
    } finally {
      setLoading(null);
    }
  }

  return (
    <>
      {/* Monthly / Annual toggle */}
      <div className="mb-6 flex items-center gap-3">
        <span className={cn("text-sm", billing === "monthly" ? "font-semibold" : "text-base-content/50")}>Monthly</span>
        <input
          type="checkbox"
          className="toggle toggle-primary"
          checked={billing === "annual"}
          onChange={(e) => setBilling(e.target.checked ? "annual" : "monthly")}
          aria-label="Toggle annual billing"
        />
        <span className={cn("text-sm", billing === "annual" ? "font-semibold" : "text-base-content/50")}>
          Annual <span className="badge badge-success badge-sm ml-1">Save ~17%</span>
        </span>
      </div>

      {!billingEnabled && (
        <div className="alert alert-warning mb-4">
          <span>Billing is not configured. Upgrades are unavailable in this environment.</span>
        </div>
      )}

      {!orgId && (
        <div className="alert alert-info mb-4">
          <span>No organization found. Create an organization to manage your plan.</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {Object.values(PLANS).map((p) => {
          const price = billing === "annual" ? p.priceAnnual : p.priceMonthly;
          const isUpgrade = planOrder.indexOf(p.id) > planOrder.indexOf(currentPlan);
          const canUpgrade = billingEnabled && orgId && PAID_PLANS.has(p.id) && p.id !== currentPlan;

          return (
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
                  {price === 0 ? (
                    "Free"
                  ) : billing === "annual" ? (
                    <>
                      ${price}
                      <span className="ml-1 font-normal text-base-content/50 text-sm">/yr</span>
                    </>
                  ) : (
                    <>
                      ${price}
                      <span className="ml-1 font-normal text-base-content/50 text-sm">/mo</span>
                    </>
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
                  ) : canUpgrade ? (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => handleUpgrade(p.id)}
                      disabled={loading !== null}
                    >
                      {loading === p.id ? (
                        <span className="loading loading-spinner loading-xs" />
                      ) : isUpgrade ? (
                        "Upgrade"
                      ) : (
                        "Downgrade"
                      )}
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
