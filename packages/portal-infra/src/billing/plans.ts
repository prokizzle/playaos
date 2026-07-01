import type { PlanId } from "@playa-os/db/plans";

/**
 * Stripe price mapping for org-plan billing (M5). Maps the app's plan tiers to
 * the Stripe price IDs configured per environment (STRIPE_PRICE_<TIER>_<INTERVAL>),
 * and back again for the webhook. Kept env-driven (not hard-coded IDs) so test /
 * live modes use their own prices without a code change.
 */

export type BillingInterval = "monthly" | "annual";

/**
 * Plan tiers that are actually purchasable — "free" has no Stripe price. Derived
 * from this explicit list (not Exclude<PlanId,"free">) so a future non-free tier
 * isn't silently treated as purchasable; `satisfies` still pins each entry to a
 * real PlanId.
 */
const PAID_PLAN_IDS = ["camp", "network"] as const satisfies readonly PlanId[];
export type PaidPlanId = (typeof PAID_PLAN_IDS)[number];

const BILLING_INTERVALS: readonly BillingInterval[] = ["monthly", "annual"];

/** Env var holding the Stripe price for a (tier, interval), e.g. STRIPE_PRICE_CAMP_MONTHLY. */
function priceEnvVar(plan: PaidPlanId, interval: BillingInterval): string {
  return `STRIPE_PRICE_${plan.toUpperCase()}_${interval.toUpperCase()}`;
}

/**
 * The configured Stripe price ID for a paid tier + interval. Throws if the env
 * var is unset so a misconfigured checkout fails loudly rather than creating a
 * session with an undefined price.
 */
export function planToPriceId(plan: PaidPlanId, interval: BillingInterval): string {
  const envVar = priceEnvVar(plan, interval);
  const priceId = process.env[envVar];
  if (!priceId) {
    throw new Error(`${envVar} is not set`);
  }
  return priceId;
}

/**
 * Reverse-map a Stripe price ID back to a plan tier (for the webhook, which sees
 * the purchased price on checkout.session.completed). Returns null for an
 * unrecognized price so the caller can decide how to handle drift.
 */
export function priceIdToPlan(priceId: string): PaidPlanId | null {
  for (const plan of PAID_PLAN_IDS) {
    for (const interval of BILLING_INTERVALS) {
      if (process.env[priceEnvVar(plan, interval)] === priceId) {
        return plan;
      }
    }
  }
  return null;
}
