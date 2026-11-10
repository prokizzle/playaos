import type { NextRequest } from "next/server";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const constructEvent = vi.hoisted(() => vi.fn());
const insertValues = vi.hoisted(() => vi.fn());
const webhookFindFirst = vi.hoisted(() => vi.fn());
const orgFindFirst = vi.hoisted(() => vi.fn());
const getOrgIdByCustomer = vi.hoisted(() => vi.fn());
const updateWhere = vi.hoisted(() => vi.fn((..._args: unknown[]) => Promise.resolve()));
const orgReturning = vi.hoisted(() => vi.fn());
const setPayloads = vi.hoisted(() => [] as Array<Record<string, unknown>>);

vi.mock("@playa-os/db", () => ({
  getOrgIdByStripeCustomerId: (...args: unknown[]) => getOrgIdByCustomer(...args),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    insert: () => ({ values: (...args: unknown[]) => insertValues(...args) }),
    update: () => ({
      set: (payload: Record<string, unknown>) => {
        setPayloads.push(payload);
        return {
          // Thenable (webhook_logs updates await where()) that also exposes .returning()
          // for the org conditional-update compare-and-set.
          where: (...args: unknown[]) => {
            updateWhere(...args);
            return Object.assign(Promise.resolve(undefined), {
              returning: (...r: unknown[]) => orgReturning(...r),
            });
          },
        };
      },
    }),
    query: {
      webhookLogs: { findFirst: (...args: unknown[]) => webhookFindFirst(...args) },
      organizations: { findFirst: (...args: unknown[]) => orgFindFirst(...args) },
    },
  },
}));

vi.mock("@playa-os/db/schema", () => ({
  organizations: { id: "organizations.id" },
  webhookLogs: { provider: "webhook_logs.provider", providerEventId: "webhook_logs.provider_event_id" },
}));

vi.mock("@playa-os/portal-infra/billing/stripe", () => ({
  getStripe: () => ({ webhooks: { constructEvent: (...args: unknown[]) => constructEvent(...args) } }),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));

import { POST } from "./route";

const ORG_ID = "11111111-1111-4111-8111-111111111111";

function makeRequest(): NextRequest {
  return new Request("https://camp.playaos.app/api/webhooks/stripe", {
    method: "POST",
    headers: { "stripe-signature": "t=1,v1=sig" },
    body: "raw-body",
  }) as unknown as NextRequest;
}

function orgSet(): Record<string, unknown> | undefined {
  return setPayloads.find((p) => "plan" in p);
}

beforeEach(() => {
  setPayloads.length = 0;
  vi.clearAllMocks();
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
  process.env.STRIPE_SECRET_KEY = "sk_test_x";
  insertValues.mockResolvedValue(undefined);
  updateWhere.mockImplementation(() => Promise.resolve());
  orgFindFirst.mockResolvedValue({ lastStripeEventAt: null });
  // Default: the conditional org UPDATE affects one row (event applied).
  orgReturning.mockResolvedValue([{ id: ORG_ID }]);
});

afterEach(() => {
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
});

describe("stripe webhook POST", () => {
  it("500s when STRIPE_WEBHOOK_SECRET is unset", async () => {
    delete process.env.STRIPE_WEBHOOK_SECRET;
    const res = await POST(makeRequest());
    expect(res.status).toBe(500);
    expect(constructEvent).not.toHaveBeenCalled();
  });

  it("500s when STRIPE_SECRET_KEY is unset (config error is retryable, not a 400)", async () => {
    delete process.env.STRIPE_SECRET_KEY;
    const res = await POST(makeRequest());
    expect(res.status).toBe(500);
    expect(constructEvent).not.toHaveBeenCalled();
  });

  it("400s on an invalid signature", async () => {
    constructEvent.mockImplementation(() => {
      throw new Error("bad sig");
    });
    const res = await POST(makeRequest());
    expect(res.status).toBe(400);
  });

  it("ACKs an unhandled event type without writing", async () => {
    constructEvent.mockReturnValue({ id: "evt_1", type: "invoice.paid", data: { object: {} } });
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ applied: false });
    expect(insertValues).not.toHaveBeenCalled();
  });

  it("upgrades the org on checkout.session.completed", async () => {
    constructEvent.mockReturnValue({
      id: "evt_2",
      type: "checkout.session.completed",
      created: 1700000000,
      data: { object: { metadata: { orgId: ORG_ID, plan: "camp" }, customer: "cus_1", subscription: "sub_1" } },
    });
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ provider: "stripe", providerEventId: "evt_2", orgId: ORG_ID }),
    );
    expect(orgSet()).toMatchObject({ plan: "camp", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1" });
  });

  it("extracts ids from expanded customer/subscription objects", async () => {
    constructEvent.mockReturnValue({
      id: "evt_8",
      type: "checkout.session.completed",
      created: 1700000000,
      data: {
        object: {
          metadata: { orgId: ORG_ID, plan: "camp" },
          customer: { id: "cus_exp" },
          subscription: { id: "sub_exp" },
        },
      },
    });
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(orgSet()).toMatchObject({ plan: "camp", stripeCustomerId: "cus_exp", stripeSubscriptionId: "sub_exp" });
  });

  it("does not null existing customer/subscription ids when the checkout omits them", async () => {
    // orgId resolved from metadata, but no customer/subscription on the session:
    // the update must set only `plan`, never overwrite the stored ids with null.
    constructEvent.mockReturnValue({
      id: "evt_9",
      type: "checkout.session.completed",
      created: 1700000000,
      data: { object: { metadata: { orgId: ORG_ID, plan: "camp" } } },
    });
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(orgSet()).toMatchObject({ plan: "camp" });
  });

  it("does not downgrade a payer when the checkout carries no valid paid plan", async () => {
    constructEvent.mockReturnValue({
      id: "evt_3",
      type: "checkout.session.completed",
      created: 1700000000,
      data: { object: { metadata: { orgId: ORG_ID }, customer: "cus_1" } },
    });
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ applied: false });
    expect(insertValues).not.toHaveBeenCalled();
    expect(orgSet()).toBeUndefined();
  });

  it("downgrades to free on customer.subscription.deleted (org resolved by customer)", async () => {
    getOrgIdByCustomer.mockResolvedValue(ORG_ID);
    constructEvent.mockReturnValue({
      id: "evt_4",
      type: "customer.subscription.deleted",
      created: 1700000000,
      data: { object: { customer: "cus_1" } },
    });
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(getOrgIdByCustomer).toHaveBeenCalledWith("cus_1");
    expect(orgSet()).toMatchObject({ plan: "free", stripeSubscriptionId: null });
  });

  it("ACKs as duplicate when the event was already processed", async () => {
    insertValues.mockRejectedValueOnce({ code: "23505" });
    webhookFindFirst.mockResolvedValue({ processingStatus: "processed" });
    constructEvent.mockReturnValue({
      id: "evt_2",
      type: "checkout.session.completed",
      created: 1700000000,
      data: { object: { metadata: { orgId: ORG_ID, plan: "camp" }, customer: "cus_1", subscription: "sub_1" } },
    });
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ duplicate: true });
    expect(orgSet()).toBeUndefined();
  });

  it("re-processes when a prior attempt is still pending (Stripe retry of a transient failure)", async () => {
    insertValues.mockRejectedValueOnce({ code: "23505" });
    webhookFindFirst.mockResolvedValue({ processingStatus: "pending" });
    constructEvent.mockReturnValue({
      id: "evt_2",
      type: "checkout.session.completed",
      created: 1700000000,
      data: { object: { metadata: { orgId: ORG_ID, plan: "network" }, customer: "cus_1", subscription: "sub_1" } },
    });
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(orgSet()).toMatchObject({ plan: "network", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1" });
  });

  it("re-processes when a prior attempt is 'failed' (recovers a transient DB error)", async () => {
    insertValues.mockRejectedValueOnce({ code: "23505" });
    webhookFindFirst.mockResolvedValue({ processingStatus: "failed" });
    constructEvent.mockReturnValue({
      id: "evt_2",
      type: "checkout.session.completed",
      created: 1700000000,
      data: { object: { metadata: { orgId: ORG_ID, plan: "camp" }, customer: "cus_1", subscription: "sub_1" } },
    });
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(orgSet()).toMatchObject({ plan: "camp", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1" });
  });

  it("resolves the org from the customer when checkout carries no orgId metadata", async () => {
    getOrgIdByCustomer.mockResolvedValue(ORG_ID);
    constructEvent.mockReturnValue({
      id: "evt_5",
      type: "checkout.session.completed",
      created: 1700000000,
      data: { object: { metadata: { plan: "camp" }, customer: "cus_1", subscription: "sub_1" } },
    });
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(getOrgIdByCustomer).toHaveBeenCalledWith("cus_1");
    expect(orgSet()).toMatchObject({ plan: "camp", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1" });
  });

  it("ACKs unmapped when a checkout has neither orgId metadata nor a resolvable customer", async () => {
    constructEvent.mockReturnValue({
      id: "evt_6",
      type: "checkout.session.completed",
      created: 1700000000,
      data: { object: { metadata: { plan: "camp" } } },
    });
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ applied: false });
    expect(insertValues).not.toHaveBeenCalled();
    expect(orgSet()).toBeUndefined();
  });

  it("500s and marks the event 'failed' when the plan write throws (so Stripe retries)", async () => {
    orgReturning.mockRejectedValueOnce(new Error("db down"));
    constructEvent.mockReturnValue({
      id: "evt_7",
      type: "checkout.session.completed",
      created: 1700000000,
      data: { object: { metadata: { orgId: ORG_ID, plan: "camp" }, customer: "cus_1", subscription: "sub_1" } },
    });
    const res = await POST(makeRequest());
    expect(res.status).toBe(500);
    expect(setPayloads.some((p) => p.processingStatus === "failed")).toBe(true);
  });

  it("stamps lastStripeEventAt with the event's created time on apply (PLA-888)", async () => {
    constructEvent.mockReturnValue({
      id: "evt_10",
      type: "checkout.session.completed",
      created: 1700000000,
      data: { object: { metadata: { orgId: ORG_ID, plan: "camp" }, customer: "cus_1", subscription: "sub_1" } },
    });
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(orgSet()?.lastStripeEventAt).toBe(new Date(1700000000 * 1000).toISOString());
  });

  it("skips a superseded (older) event — the conditional update matches 0 rows (PLA-888)", async () => {
    // The atomic compare-and-set (org_id + lastStripeEventAt < eventAt) matched no row,
    // i.e. a strictly-newer event already applied → superseded.
    orgReturning.mockResolvedValueOnce([]);
    constructEvent.mockReturnValue({
      id: "evt_11",
      type: "checkout.session.completed",
      created: 1700000000,
      data: { object: { metadata: { orgId: ORG_ID, plan: "camp" }, customer: "cus_1", subscription: "sub_1" } },
    });
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ superseded: true });
  });
});
