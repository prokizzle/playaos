"use client";

import { useState, useTransition } from "react";

import { Button } from "@playaos/ui-kit";

import type { BillingUrlResult } from "./actions";

export interface PaidPlanOption {
  id: "camp" | "network";
  name: string;
  priceMonthly: number;
  priceAnnual: number;
}

interface BillingActionsProps {
  currentPlan: string;
  hasBillingAccount: boolean;
  /** True when the org has an active Stripe subscription — plan changes then go through the portal. */
  hasActiveSubscription: boolean;
  paidPlans: PaidPlanOption[];
  actions: {
    createCheckoutSession: (plan: string, interval: string) => Promise<BillingUrlResult>;
    createBillingPortalSession: () => Promise<BillingUrlResult>;
  };
}

export function BillingActions({
  currentPlan,
  hasBillingAccount,
  hasActiveSubscription,
  paidPlans,
  actions,
}: BillingActionsProps) {
  const [interval, setInterval] = useState<"monthly" | "annual">("monthly");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  function run(action: () => Promise<BillingUrlResult>, key: string) {
    setError(null);
    setBusyKey(key);
    startTransition(async () => {
      try {
        const result = await action();
        if ("url" in result) {
          window.location.href = result.url;
          // Navigation normally unmounts this; if the redirect is somehow blocked,
          // clear the busy state after a beat so the button isn't stuck forever.
          window.setTimeout(() => setBusyKey(null), 5000);
          return;
        }
        setError(result.error);
      } catch {
        setError("Something went wrong. Please try again.");
      }
      setBusyKey(null);
    });
  }

  return (
    <div className="space-y-4">
      <div className="join">
        <button
          type="button"
          className={`btn join-item btn-sm ${interval === "monthly" ? "btn-active" : ""}`}
          onClick={() => setInterval("monthly")}
        >
          Monthly
        </button>
        <button
          type="button"
          className={`btn join-item btn-sm ${interval === "annual" ? "btn-active" : ""}`}
          onClick={() => setInterval("annual")}
        >
          Annual
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {paidPlans.map((plan) => {
          const price = interval === "monthly" ? plan.priceMonthly : plan.priceAnnual;
          const isCurrent = plan.id === currentPlan;
          return (
            <div key={plan.id} className="border-base-300 rounded-lg border p-4">
              <div className="font-semibold">{plan.name}</div>
              <div className="text-2xl font-bold">
                ${price}
                <span className="text-base-content/60 text-sm font-normal">
                  /{interval === "monthly" ? "mo" : "yr"}
                </span>
              </div>
              <Button
                variant="primary"
                size="sm"
                className="mt-3 w-full"
                disabled={isCurrent || hasActiveSubscription || pending}
                loading={pending && busyKey === `checkout:${plan.id}`}
                onClick={() => run(() => actions.createCheckoutSession(plan.id, interval), `checkout:${plan.id}`)}
              >
                {isCurrent ? "Current plan" : `Upgrade to ${plan.name}`}
              </Button>
            </div>
          );
        })}
      </div>

      {hasActiveSubscription && (
        <p className="text-base-content/60 text-sm">
          You have an active subscription. Use <span className="font-medium">Manage billing</span> to change or cancel
          your plan.
        </p>
      )}

      {hasBillingAccount && (
        <Button
          variant="outline"
          size="sm"
          disabled={pending}
          loading={pending && busyKey === "portal"}
          onClick={() => run(() => actions.createBillingPortalSession(), "portal")}
        >
          Manage billing
        </Button>
      )}

      {error && <p className="text-error text-sm">{error}</p>}
    </div>
  );
}
