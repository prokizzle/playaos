import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const stripeCheckoutCreate = vi.hoisted(() => vi.fn());
const stripePortalCreate = vi.hoisted(() => vi.fn());
const planToPriceId = vi.hoisted(() => vi.fn());
const requirePlatformUser = vi.hoisted(() => vi.fn());
const requireOrgAccess = vi.hoisted(() => vi.fn());
const getOrgBilling = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/portal-infra/billing/stripe", () => ({
  getStripe: () => ({
    checkout: { sessions: { create: (...args: unknown[]) => stripeCheckoutCreate(...args) } },
    billingPortal: { sessions: { create: (...args: unknown[]) => stripePortalCreate(...args) } },
  }),
}));

vi.mock("@playa-os/portal-infra/billing/plans", () => ({
  planToPriceId: (...args: unknown[]) => planToPriceId(...args),
}));

vi.mock("@/lib/platform-auth", () => ({
  requirePlatformUser: (...args: unknown[]) => requirePlatformUser(...args),
  requireOrgAccess: (...args: unknown[]) => requireOrgAccess(...args),
}));

vi.mock("./data", () => ({ getOrgBilling: (...args: unknown[]) => getOrgBilling(...args) }));

import { createBillingPortalSession, createCheckoutSession } from "./actions";

const ORG = "11111111-1111-4111-8111-111111111111";
const ORIGINAL_APP_URL = process.env.NEXT_PUBLIC_APP_URL;

afterEach(() => {
  // Restore so mutating NEXT_PUBLIC_APP_URL here can't leak into other suites in the same process.
  if (ORIGINAL_APP_URL === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
  else process.env.NEXT_PUBLIC_APP_URL = ORIGINAL_APP_URL;
});

beforeEach(() => {
  vi.clearAllMocks();
  process.env.NEXT_PUBLIC_APP_URL = "https://app.test";
  requirePlatformUser.mockResolvedValue({ id: "user-1", email: "a@b.com" });
  requireOrgAccess.mockResolvedValue({ id: ORG, name: "Camp", slug: "camp" });
  planToPriceId.mockReturnValue("price_camp_m");
  getOrgBilling.mockResolvedValue({
    plan: "free",
    planExpiresAt: null,
    stripeCustomerId: null,
    stripeSubscriptionId: null,
  });
  stripeCheckoutCreate.mockResolvedValue({ url: "https://checkout.stripe/x" });
  stripePortalCreate.mockResolvedValue({ url: "https://portal.stripe/x" });
});

describe("createCheckoutSession", () => {
  it("creates a subscription session with the tier price + orgId/plan metadata", async () => {
    const res = await createCheckoutSession(ORG, "camp", "monthly");
    expect(res).toEqual({ url: "https://checkout.stripe/x" });
    expect(planToPriceId).toHaveBeenCalledWith("camp", "monthly");
    expect(stripeCheckoutCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: "subscription",
        line_items: [{ price: "price_camp_m", quantity: 1 }],
        client_reference_id: ORG,
        metadata: { orgId: ORG, plan: "camp" },
      }),
    );
  });

  it("reuses the org's existing Stripe customer (no active subscription)", async () => {
    getOrgBilling.mockResolvedValue({ plan: "free", stripeCustomerId: "cus_1", stripeSubscriptionId: null });
    await createCheckoutSession(ORG, "network", "annual");
    expect(stripeCheckoutCreate).toHaveBeenCalledWith(expect.objectContaining({ customer: "cus_1" }));
  });

  it("omits customer when the org has no Stripe customer yet", async () => {
    getOrgBilling.mockResolvedValue({ plan: "free", stripeCustomerId: null, stripeSubscriptionId: null });
    await createCheckoutSession(ORG, "camp", "monthly");
    expect(stripeCheckoutCreate).toHaveBeenCalledWith(expect.not.objectContaining({ customer: expect.anything() }));
  });

  it("blocks a second subscription when one is already active (routes to portal)", async () => {
    getOrgBilling.mockResolvedValue({ plan: "camp", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1" });
    const res = await createCheckoutSession(ORG, "network", "monthly");
    expect(res).toMatchObject({ error: expect.stringContaining("Manage billing") });
    expect(stripeCheckoutCreate).not.toHaveBeenCalled();
  });

  it("enforces access with (orgId, user.id)", async () => {
    await createCheckoutSession(ORG, "camp", "monthly");
    expect(requireOrgAccess).toHaveBeenCalledWith(ORG, "user-1");
  });

  it("fails fast (no Stripe call) when NEXT_PUBLIC_APP_URL is unset", async () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    const res = await createCheckoutSession(ORG, "camp", "monthly");
    expect(res).toMatchObject({ error: expect.stringContaining("NEXT_PUBLIC_APP_URL") });
    expect(stripeCheckoutCreate).not.toHaveBeenCalled();
  });

  it("rejects without org access, without calling Stripe", async () => {
    requireOrgAccess.mockResolvedValue(null);
    const res = await createCheckoutSession(ORG, "camp", "monthly");
    expect(res).toMatchObject({ error: expect.any(String) });
    expect(stripeCheckoutCreate).not.toHaveBeenCalled();
  });

  it("rejects an invalid plan / interval, without calling Stripe", async () => {
    expect(await createCheckoutSession(ORG, "free", "monthly")).toMatchObject({ error: expect.any(String) });
    expect(await createCheckoutSession(ORG, "camp", "weekly")).toMatchObject({ error: expect.any(String) });
    expect(stripeCheckoutCreate).not.toHaveBeenCalled();
  });
});

describe("createBillingPortalSession", () => {
  it("opens a portal session for an org with a Stripe customer", async () => {
    getOrgBilling.mockResolvedValue({ plan: "camp", stripeCustomerId: "cus_1" });
    const res = await createBillingPortalSession(ORG);
    expect(res).toEqual({ url: "https://portal.stripe/x" });
    expect(stripePortalCreate).toHaveBeenCalledWith(expect.objectContaining({ customer: "cus_1" }));
  });

  it("errors when the org has no Stripe customer yet", async () => {
    getOrgBilling.mockResolvedValue({ plan: "free", stripeCustomerId: null });
    const res = await createBillingPortalSession(ORG);
    expect(res).toMatchObject({ error: expect.any(String) });
    expect(stripePortalCreate).not.toHaveBeenCalled();
  });

  it("rejects without org access", async () => {
    requireOrgAccess.mockResolvedValue(null);
    const res = await createBillingPortalSession(ORG);
    expect(res).toMatchObject({ error: expect.any(String) });
    expect(stripePortalCreate).not.toHaveBeenCalled();
  });
});
