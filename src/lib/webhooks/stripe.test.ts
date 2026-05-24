import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// vi.mock factories are hoisted above imports — referenced vars must be in vi.hoisted().
const { mockDb, mockSubscriptionsRetrieve, mockGetStripe } = vi.hoisted(() => {
  // The mock db doubles as the transaction tx — db.transaction(fn) calls fn(mockDb)
  // so insert/values/update/set/where assertions cover both direct and tx calls.
  const db = {
    query: {
      organizations: {
        findFirst: vi.fn(),
      },
    },
    insert: vi.fn().mockReturnThis(),
    values: vi.fn().mockResolvedValue(undefined),
    update: vi.fn().mockReturnThis(),
    set: vi.fn().mockReturnThis(),
    where: vi.fn().mockResolvedValue(undefined),
    transaction: vi.fn(),
  };
  // Default: pass mockDb in as tx and surface any callback-thrown error.
  db.transaction.mockImplementation(async (fn: (tx: typeof db) => Promise<void>) => fn(db));
  const subscriptionsRetrieve = vi.fn();
  const getStripe = vi.fn(() => ({
    subscriptions: { retrieve: subscriptionsRetrieve },
  }));
  return { mockDb: db, mockSubscriptionsRetrieve: subscriptionsRetrieve, mockGetStripe: getStripe };
});

vi.mock("@/lib/drizzle", () => ({ db: mockDb }));
vi.mock("@/lib/stripe", () => ({ getStripe: mockGetStripe }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logInfo: vi.fn(),
  logWarning: vi.fn(),
}));

import { processStripeEvent } from "./stripe";

const ORG_ID = "00000000-0000-4000-8000-000000000001";
const CUSTOMER_ID = "cus_test_1";
const SUB_ID = "sub_test_1";
const PRICE_CAMP_M = "price_camp_monthly_test";
const PRICE_NETWORK_A = "price_network_annual_test";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("STRIPE_PRICE_CAMP_MONTHLY", PRICE_CAMP_M);
  vi.stubEnv("STRIPE_PRICE_CAMP_ANNUAL", "price_camp_annual_test");
  vi.stubEnv("STRIPE_PRICE_NETWORK_MONTHLY", "price_network_monthly_test");
  vi.stubEnv("STRIPE_PRICE_NETWORK_ANNUAL", PRICE_NETWORK_A);
  mockDb.query.organizations.findFirst.mockReset();
  mockDb.insert.mockReturnThis();
  mockDb.values.mockResolvedValue(undefined);
  mockDb.update.mockReturnThis();
  mockDb.set.mockReturnThis();
  mockDb.where.mockResolvedValue(undefined);
  mockDb.transaction.mockImplementation(async (fn: (tx: typeof mockDb) => Promise<void>) => fn(mockDb));
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function makeEvent(type: string, object: unknown, id = `evt_${type}_1`) {
  return {
    id,
    type,
    data: { object },
    object: "event" as const,
  } as unknown as Parameters<typeof processStripeEvent>[0];
}

async function assertDedupDelivery(eventType: string) {
  mockDb.query.organizations.findFirst.mockResolvedValue({ id: ORG_ID });
  mockDb.values.mockRejectedValueOnce(Object.assign(new Error("duplicate"), { code: "23505" }));
  const event = makeEvent(eventType, {
    id: SUB_ID,
    customer: CUSTOMER_ID,
    items: { data: [{ price: { id: PRICE_CAMP_M } }] },
  });
  expect(await processStripeEvent(event)).toEqual({ processed: false, reason: "duplicate" });
}

describe("processStripeEvent — checkout.session.completed", () => {
  it("updates org plan and stripeSubscriptionId, returns processed", async () => {
    mockSubscriptionsRetrieve.mockResolvedValue({
      id: SUB_ID,
      customer: CUSTOMER_ID,
      items: { data: [{ price: { id: PRICE_CAMP_M } }] },
    });

    const event = makeEvent("checkout.session.completed", {
      customer: CUSTOMER_ID,
      subscription: SUB_ID,
      metadata: { orgId: ORG_ID },
      mode: "subscription",
    });

    const result = await processStripeEvent(event);

    expect(result).toEqual({ processed: true });
    expect(mockDb.insert).toHaveBeenCalledTimes(1);
    expect(mockDb.values).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "stripe",
        providerEventId: event.id,
        eventType: "checkout.session.completed",
        orgId: ORG_ID,
      }),
    );
    expect(mockDb.update).toHaveBeenCalledTimes(1);
    expect(mockDb.set).toHaveBeenCalledWith(
      expect.objectContaining({ plan: "camp", stripeSubscriptionId: SUB_ID, planExpiresAt: null }),
    );
  });

  it("falls back to customer lookup when metadata.orgId is missing", async () => {
    mockDb.query.organizations.findFirst.mockResolvedValue({ id: ORG_ID });
    mockSubscriptionsRetrieve.mockResolvedValue({
      id: SUB_ID,
      customer: CUSTOMER_ID,
      items: { data: [{ price: { id: PRICE_NETWORK_A } }] },
    });

    const event = makeEvent("checkout.session.completed", {
      customer: CUSTOMER_ID,
      subscription: SUB_ID,
      metadata: {},
      mode: "subscription",
    });

    const result = await processStripeEvent(event);
    expect(result).toEqual({ processed: true });
    expect(mockDb.set).toHaveBeenCalledWith(expect.objectContaining({ plan: "network", stripeSubscriptionId: SUB_ID }));
  });

  it("returns 'no orgId' when neither metadata nor customer lookup resolves", async () => {
    mockDb.query.organizations.findFirst.mockResolvedValue(undefined);
    const event = makeEvent("checkout.session.completed", {
      customer: CUSTOMER_ID,
      subscription: SUB_ID,
      metadata: {},
      mode: "subscription",
    });

    const result = await processStripeEvent(event);
    expect(result).toEqual({ processed: false, reason: "no orgId" });
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it("throws on unmapped priceId so Stripe retries instead of silently dropping the event", async () => {
    mockSubscriptionsRetrieve.mockResolvedValue({
      id: SUB_ID,
      customer: CUSTOMER_ID,
      items: { data: [{ price: { id: "price_unknown" } }] },
    });
    const event = makeEvent("checkout.session.completed", {
      customer: CUSTOMER_ID,
      subscription: SUB_ID,
      metadata: { orgId: ORG_ID },
      mode: "subscription",
    });

    await expect(processStripeEvent(event)).rejects.toThrow(/Unknown Stripe priceId/);
    expect(mockDb.insert).not.toHaveBeenCalled();
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it("dedups duplicate event by short-circuiting on unique violation", async () => {
    mockSubscriptionsRetrieve.mockResolvedValue({
      id: SUB_ID,
      customer: CUSTOMER_ID,
      items: { data: [{ price: { id: PRICE_CAMP_M } }] },
    });
    const dupErr = Object.assign(new Error("duplicate key value violates unique constraint"), { code: "23505" });
    mockDb.values.mockRejectedValueOnce(dupErr);

    const event = makeEvent("checkout.session.completed", {
      customer: CUSTOMER_ID,
      subscription: SUB_ID,
      metadata: { orgId: ORG_ID },
      mode: "subscription",
    });

    const result = await processStripeEvent(event);
    expect(result).toEqual({ processed: false, reason: "duplicate" });
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it("runs claim+update inside a transaction so failed updates roll back the dedup row", async () => {
    mockSubscriptionsRetrieve.mockResolvedValue({
      id: SUB_ID,
      customer: CUSTOMER_ID,
      items: { data: [{ price: { id: PRICE_CAMP_M } }] },
    });
    // Simulate a transient DB failure on the org update step.
    const transientErr = Object.assign(new Error("connection terminated"), { code: "08006" });
    mockDb.where.mockRejectedValueOnce(transientErr);

    const event = makeEvent("checkout.session.completed", {
      customer: CUSTOMER_ID,
      subscription: SUB_ID,
      metadata: { orgId: ORG_ID },
      mode: "subscription",
    });

    // Non-unique-violation errors must propagate so Stripe retries the webhook.
    await expect(processStripeEvent(event)).rejects.toBe(transientErr);
    expect(mockDb.transaction).toHaveBeenCalledTimes(1);
    expect(mockDb.insert).toHaveBeenCalledTimes(1);
    expect(mockDb.update).toHaveBeenCalledTimes(1);
  });

  it("persists stripeCustomerId on checkout completion (belt-and-suspenders)", async () => {
    mockSubscriptionsRetrieve.mockResolvedValue({
      id: SUB_ID,
      customer: CUSTOMER_ID,
      items: { data: [{ price: { id: PRICE_CAMP_M } }] },
    });
    const event = makeEvent("checkout.session.completed", {
      customer: CUSTOMER_ID,
      subscription: SUB_ID,
      metadata: { orgId: ORG_ID },
      mode: "subscription",
    });

    const result = await processStripeEvent(event);
    expect(result).toEqual({ processed: true });
    expect(mockDb.set).toHaveBeenCalledWith(
      expect.objectContaining({ plan: "camp", stripeSubscriptionId: SUB_ID, stripeCustomerId: CUSTOMER_ID }),
    );
  });

  it("returns no subscription when checkout session lacks a subscription id", async () => {
    const event = makeEvent("checkout.session.completed", {
      customer: CUSTOMER_ID,
      subscription: null,
      metadata: { orgId: ORG_ID },
      mode: "subscription",
    });

    const result = await processStripeEvent(event);
    expect(result).toEqual({ processed: false, reason: "no subscription" });
    expect(mockSubscriptionsRetrieve).not.toHaveBeenCalled();
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it("accepts expanded customer object when resolving org from Stripe customer id", async () => {
    mockDb.query.organizations.findFirst.mockResolvedValue({ id: ORG_ID });
    mockSubscriptionsRetrieve.mockResolvedValue({
      id: SUB_ID,
      customer: CUSTOMER_ID,
      items: { data: [{ price: { id: PRICE_CAMP_M } }] },
    });

    const event = makeEvent("checkout.session.completed", {
      customer: { id: CUSTOMER_ID },
      subscription: SUB_ID,
      metadata: {},
      mode: "subscription",
    });

    await expect(processStripeEvent(event)).resolves.toEqual({ processed: true });
    expect(mockDb.query.organizations.findFirst).toHaveBeenCalled();
  });

  it("omits stripeCustomerId in org update when checkout session has no customer id", async () => {
    mockSubscriptionsRetrieve.mockResolvedValue({
      id: SUB_ID,
      customer: CUSTOMER_ID,
      items: { data: [{ price: { id: PRICE_CAMP_M } }] },
    });

    const event = makeEvent("checkout.session.completed", {
      customer: null,
      subscription: SUB_ID,
      metadata: { orgId: ORG_ID },
      mode: "subscription",
    });

    await processStripeEvent(event);
    expect(mockDb.set).toHaveBeenCalledWith(expect.objectContaining({ plan: "camp", stripeSubscriptionId: SUB_ID }));
    expect(mockDb.set).toHaveBeenCalledWith(expect.not.objectContaining({ stripeCustomerId: expect.anything() }));
  });
});

describe("processStripeEvent — customer.subscription.updated", () => {
  it("re-resolves plan from current price ID", async () => {
    mockDb.query.organizations.findFirst.mockResolvedValue({ id: ORG_ID });
    const event = makeEvent("customer.subscription.updated", {
      id: SUB_ID,
      customer: CUSTOMER_ID,
      items: { data: [{ price: { id: PRICE_NETWORK_A } }] },
    });

    const result = await processStripeEvent(event);
    expect(result).toEqual({ processed: true });
    expect(mockDb.set).toHaveBeenCalledWith(expect.objectContaining({ plan: "network", stripeSubscriptionId: SUB_ID }));
  });

  it("returns no orgId when subscription customer is not linked to an org", async () => {
    mockDb.query.organizations.findFirst.mockResolvedValue(undefined);
    const event = makeEvent("customer.subscription.updated", {
      id: SUB_ID,
      customer: CUSTOMER_ID,
      items: { data: [{ price: { id: PRICE_CAMP_M } }] },
    });

    expect(await processStripeEvent(event)).toEqual({ processed: false, reason: "no orgId" });
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("throws when subscription price id is unknown", async () => {
    mockDb.query.organizations.findFirst.mockResolvedValue({ id: ORG_ID });
    const event = makeEvent("customer.subscription.updated", {
      id: SUB_ID,
      customer: CUSTOMER_ID,
      items: { data: [{ price: { id: "price_nope" } }] },
    });

    await expect(processStripeEvent(event)).rejects.toThrow(/Unknown Stripe priceId/);
  });

  it("short-circuits duplicate subscription.updated deliveries", async () => {
    await assertDedupDelivery("customer.subscription.updated");
  });

  it("handles expanded subscription customer object", async () => {
    mockDb.query.organizations.findFirst.mockResolvedValue({ id: ORG_ID });
    const event = makeEvent("customer.subscription.updated", {
      id: SUB_ID,
      customer: { id: CUSTOMER_ID },
      items: { data: [{ price: { id: PRICE_CAMP_M } }] },
    });

    expect(await processStripeEvent(event)).toEqual({ processed: true });
  });
});

describe("processStripeEvent — customer.subscription.created", () => {
  it("uses the same handler path as subscription.updated", async () => {
    mockDb.query.organizations.findFirst.mockResolvedValue({ id: ORG_ID });
    const event = makeEvent("customer.subscription.created", {
      id: SUB_ID,
      customer: CUSTOMER_ID,
      items: { data: [{ price: { id: PRICE_CAMP_M } }] },
    });

    expect(await processStripeEvent(event)).toEqual({ processed: true });
  });
});

describe("processStripeEvent — customer.subscription.deleted", () => {
  it("reverts plan to free and clears subscription state", async () => {
    mockDb.query.organizations.findFirst.mockResolvedValue({ id: ORG_ID });
    const event = makeEvent("customer.subscription.deleted", {
      id: SUB_ID,
      customer: CUSTOMER_ID,
      items: { data: [{ price: { id: PRICE_CAMP_M } }] },
    });

    const result = await processStripeEvent(event);
    expect(result).toEqual({ processed: true });
    expect(mockDb.set).toHaveBeenCalledWith({
      plan: "free",
      stripeSubscriptionId: null,
      planExpiresAt: null,
    });
  });

  it("returns no orgId when deleting a subscription for an unknown customer", async () => {
    mockDb.query.organizations.findFirst.mockResolvedValue(undefined);
    const event = makeEvent("customer.subscription.deleted", {
      id: SUB_ID,
      customer: CUSTOMER_ID,
      items: { data: [{ price: { id: PRICE_CAMP_M } }] },
    });

    expect(await processStripeEvent(event)).toEqual({ processed: false, reason: "no orgId" });
  });

  it("dedups subscription.deleted webhook deliveries", async () => {
    await assertDedupDelivery("customer.subscription.deleted");
  });
});

describe("processStripeEvent — invoice.payment_failed", () => {
  it("logs only — does not mutate org state", async () => {
    const event = makeEvent("invoice.payment_failed", {
      id: "in_test",
      customer: CUSTOMER_ID,
    });

    const result = await processStripeEvent(event);
    expect(result).toEqual({ processed: true, reason: "logged" });
    expect(mockDb.update).not.toHaveBeenCalled();
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("passes expanded customer through to structured log context", async () => {
    const event = makeEvent("invoice.payment_failed", {
      id: "in_test",
      customer: { id: CUSTOMER_ID },
    });

    expect(await processStripeEvent(event)).toEqual({ processed: true, reason: "logged" });
  });
});

describe("processStripeEvent — unknown event types", () => {
  it("returns 'ignored' without mutation", async () => {
    const event = makeEvent("customer.created", { id: CUSTOMER_ID });
    const result = await processStripeEvent(event);
    expect(result).toEqual({ processed: false, reason: "ignored" });
    expect(mockDb.update).not.toHaveBeenCalled();
    expect(mockDb.insert).not.toHaveBeenCalled();
  });
});
