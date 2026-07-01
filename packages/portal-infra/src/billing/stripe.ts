import "server-only";

import Stripe from "stripe";

/**
 * Lazily-constructed Stripe client for org-plan subscription billing (M5).
 * Server-only — the secret key must never reach a client bundle. Shared by the
 * platform checkout flow and the portal Stripe webhook (both depend on
 * @playa-os/portal-infra), so it lives here rather than in either app.
 */
let client: Stripe | null = null;

export function getStripe(): Stripe {
  if (!client) {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) {
      throw new Error("STRIPE_SECRET_KEY is not set");
    }
    client = new Stripe(key);
  }
  return client;
}
