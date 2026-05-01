// Maps a Stripe price ID back to its PlayaOS plan tier.
// The set of price IDs comes from env so a single deploy can switch test/live.
// Returns null when the price ID isn't recognized — callers should treat that
// as a configuration drift between Stripe and the env, not a normal flow.

export type BillablePlanId = "camp" | "network";

export function planFromPriceId(priceId: string): BillablePlanId | null {
  const map: Record<string, BillablePlanId> = {};
  const camp = [process.env.STRIPE_PRICE_CAMP_MONTHLY, process.env.STRIPE_PRICE_CAMP_ANNUAL];
  const network = [process.env.STRIPE_PRICE_NETWORK_MONTHLY, process.env.STRIPE_PRICE_NETWORK_ANNUAL];
  for (const id of camp) {
    if (id) map[id] = "camp";
  }
  for (const id of network) {
    if (id) map[id] = "network";
  }
  return map[priceId] ?? null;
}
