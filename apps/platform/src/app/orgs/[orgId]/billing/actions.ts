"use server";

import { type BillingInterval, type PaidPlanId, planToPriceId } from "@playa-os/portal-infra/billing/plans";
import { getStripe } from "@playa-os/portal-infra/billing/stripe";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

import { getOrgBilling } from "./data";

export type BillingUrlResult = { url: string } | { error: string };

const PAID_PLANS = new Set<PaidPlanId>(["camp", "network"]);
const INTERVALS = new Set<BillingInterval>(["monthly", "annual"]);

async function authorize(orgId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requirePlatformUser();
  const org = await requireOrgAccess(orgId, user.id);
  if (!org) return { ok: false, error: "You don't have access to this organization." };
  return { ok: true };
}

/** Base URL for Stripe success/cancel/return (platform's own origin), or null if unset. */
function resolveBaseUrl(): string | null {
  return process.env.NEXT_PUBLIC_APP_URL || null;
}

/**
 * Create a Stripe Checkout Session for a paid subscription and return its URL.
 * The webhook (PLA-875) promotes the org's plan on checkout.session.completed —
 * it reads metadata.orgId + metadata.plan, which we set here.
 */
export async function createCheckoutSession(orgId: string, plan: string, interval: string): Promise<BillingUrlResult> {
  const gate = await authorize(orgId);
  if (!gate.ok) return { error: gate.error };
  if (!PAID_PLANS.has(plan as PaidPlanId)) return { error: "Invalid plan." };
  if (!INTERVALS.has(interval as BillingInterval)) return { error: "Invalid billing interval." };

  const billing = await getOrgBilling(orgId);
  // An org with an active subscription must change plans through the billing portal —
  // Stripe Checkout in subscription mode ADDS a subscription, it doesn't switch, so a
  // fresh checkout here would double-bill. Route plan changes to Manage billing.
  if (billing?.stripeSubscriptionId) {
    return { error: 'You already have an active subscription. Use "Manage billing" to change your plan.' };
  }

  const base = resolveBaseUrl();
  if (!base) return { error: "Billing isn't configured (NEXT_PUBLIC_APP_URL is unset)." };

  try {
    const session = await getStripe().checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price: planToPriceId(plan as PaidPlanId, interval as BillingInterval), quantity: 1 }],
      success_url: `${base}/orgs/${orgId}/billing?status=success`,
      cancel_url: `${base}/orgs/${orgId}/billing?status=cancelled`,
      client_reference_id: orgId,
      metadata: { orgId, plan },
      // Reuse the org's Stripe customer if it has one; otherwise Checkout creates one
      // and the webhook persists the id from the completed session.
      ...(billing?.stripeCustomerId ? { customer: billing.stripeCustomerId } : {}),
    });
    if (!session.url) return { error: "Stripe did not return a checkout URL." };
    return { url: session.url };
  } catch (err) {
    // Don't surface raw Stripe errors (can carry internal ids) — log + return a generic message.
    logError(err, { action: "billing:checkout", extra: { orgId, plan } });
    return { error: "Could not start checkout. Please try again." };
  }
}

/** Create a Stripe Billing Portal session so an existing customer can manage/cancel. */
export async function createBillingPortalSession(orgId: string): Promise<BillingUrlResult> {
  const gate = await authorize(orgId);
  if (!gate.ok) return { error: gate.error };

  const billing = await getOrgBilling(orgId);
  if (!billing?.stripeCustomerId) {
    return { error: "No billing account yet — upgrade to a paid plan first." };
  }

  const base = resolveBaseUrl();
  if (!base) return { error: "Billing isn't configured (NEXT_PUBLIC_APP_URL is unset)." };

  try {
    const session = await getStripe().billingPortal.sessions.create({
      customer: billing.stripeCustomerId,
      return_url: `${base}/orgs/${orgId}/billing`,
    });
    return { url: session.url };
  } catch (err) {
    logError(err, { action: "billing:portal", extra: { orgId } });
    return { error: "Could not open the billing portal. Please try again." };
  }
}
