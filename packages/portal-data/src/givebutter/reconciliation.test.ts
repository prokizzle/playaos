import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dbMock = vi.hoisted(() => {
  const insertReturning = vi.fn();
  const insertChain = {
    values: vi.fn(),
    onConflictDoNothing: vi.fn(),
    onConflictDoUpdate: vi.fn(),
    returning: insertReturning,
  };
  insertChain.values.mockReturnValue(insertChain);
  insertChain.onConflictDoNothing.mockReturnValue(insertChain);
  insertChain.onConflictDoUpdate.mockReturnValue(insertChain);

  const updateReturning = vi.fn();
  const updateChain = {
    set: vi.fn(),
    where: vi.fn(),
    returning: updateReturning,
  };
  updateChain.set.mockReturnValue(updateChain);
  updateChain.where.mockReturnValue(updateChain);

  const deleteChain = {
    where: vi.fn().mockResolvedValue(undefined),
  };

  return {
    query: {
      payments: { findMany: vi.fn() },
      givebutterTierMappings: { findMany: vi.fn() },
      givebutterIntegrations: { findMany: vi.fn() },
    },
    insert: vi.fn(() => insertChain),
    update: vi.fn(() => updateChain),
    delete: vi.fn(() => deleteChain),
    insertReturning,
    updateReturning,
  };
});

const givebutterClientMock = vi.hoisted(() => ({
  getTransactions: vi.fn(),
  getTransaction: vi.fn(),
  getCampaigns: vi.fn(),
}));

const constructedApiKeys = vi.hoisted((): string[] => []);

const processPaymentMock = vi.hoisted(() => vi.fn());
const enqueueMock = vi.hoisted(() => vi.fn());
const logWarningMock = vi.hoisted(() => vi.fn());
const logErrorMock = vi.hoisted(() => vi.fn());
const resolveSecretsMock = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/db/client", () => ({ dbAdmin: dbMock }));
vi.mock("@playa-os/db/schema", () => ({
  payments: {
    id: "payments.id",
    givebutterTransactionId: "payments.givebutterTransactionId",
    orgId: "payments.orgId",
    paymentStatus: "payments.paymentStatus",
  },
  transactionReconciliationSkipped: {
    orgId: "trs.orgId",
    markerKey: "trs.markerKey",
    reason: "trs.reason",
    alertSent: "trs.alertSent",
  },
  givebutterTierMappings: { orgId: "gtm.orgId", campaignId: "gtm.campaignId" },
  givebutterIntegrations: {
    orgId: "gi.orgId",
    isActive: "gi.isActive",
    apiKey: "gi.apiKey",
    webhookSecret: "gi.webhookSecret",
    credentialsVaultId: "gi.credentialsVaultId",
  },
}));
vi.mock("drizzle-orm", () => ({
  and: vi.fn((...args: unknown[]) => ({ type: "and", args })),
  eq: vi.fn((left: unknown, right: unknown) => ({ type: "eq", left, right })),
  ne: vi.fn((left: unknown, right: unknown) => ({ type: "ne", left, right })),
  inArray: vi.fn((left: unknown, values: unknown[]) => ({ type: "inArray", left, values })),
}));
vi.mock("@playa-os/portal-data/givebutter/client", () => ({
  GivebutterClient: vi.fn(function GivebutterClient(apiKey: string) {
    constructedApiKeys.push(apiKey);
    return givebutterClientMock;
  }),
}));
vi.mock("@playa-os/portal-data/givebutter/credentials", () => ({
  resolveGivebutterSecrets: (...args: unknown[]) => resolveSecretsMock(...args),
}));
vi.mock("@playa-os/portal-data/givebutter/processors/process-payment", () => ({
  processGivebutterPayment: (...args: unknown[]) => processPaymentMock(...args),
}));
vi.mock("@playa-os/queue", () => ({
  enqueue: (...args: unknown[]) => enqueueMock(...args),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logWarning: (...args: unknown[]) => logWarningMock(...args),
  logError: (...args: unknown[]) => logErrorMock(...args),
}));

import { buildSettlePayload, reconcileOrgGivebutter, runGivebutterReconciliation } from "./reconciliation";

describe("buildSettlePayload", () => {
  it("carries payment_method and nested line_items for processGivebutterPayment", () => {
    const payload = buildSettlePayload({
      id: "txn-1",
      amount: 50,
      status: "succeeded",
      email: "a@b.com",
      first_name: "A",
      last_name: "B",
      payment_method: "ach",
      created_at: "2026-01-01T00:00:00.000Z",
      transactions: [
        {
          id: "line-1",
          amount: 50,
          line_items: [{ type: "item", description: "Dues", price: 50, discount: 0, total: 50, quantity: 1 }],
        },
      ],
    });
    expect(payload.data.payment_method).toBe("ach");
    expect(payload.data.transactions?.[0]?.line_items).toHaveLength(1);
  });
});

describe("reconcileOrgGivebutter", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-09T12:00:00.000Z"));
    constructedApiKeys.length = 0;
    vi.clearAllMocks();
    dbMock.query.givebutterTierMappings.findMany.mockResolvedValue([]);
    // Default: first insert claims the marker (alert once / refund claim).
    dbMock.insertReturning.mockResolvedValue([{ markerKey: "x" }]);
    dbMock.updateReturning.mockResolvedValue([]);
    givebutterClientMock.getCampaigns.mockResolvedValue({ data: [] });
    givebutterClientMock.getTransaction.mockResolvedValue(undefined);
    processPaymentMock.mockResolvedValue({ success: true });
    enqueueMock.mockResolvedValue({ msgId: 1 });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("promotes local pending when Givebutter reports succeeded", async () => {
    const lineItems = [
      {
        type: "item",
        description: "Camp dues",
        price: 100,
        discount: 0,
        total: 100,
        quantity: 1,
      },
    ];
    givebutterClientMock.getTransactions.mockResolvedValue({
      data: [
        {
          id: "txn-pending",
          amount: 100,
          status: "succeeded",
          email: "m@camp.test",
          payment_method: "ach",
          created_at: "2026-01-08T12:00:00.000Z",
          transactions: [{ id: "txn-pending", amount: 100, line_items: lineItems }],
        },
      ],
    });
    dbMock.query.payments.findMany.mockResolvedValue([
      { id: "pay-1", givebutterTransactionId: "txn-pending", paymentStatus: "pending" },
    ]);

    const stats = await reconcileOrgGivebutter("org-1", "gb-key");
    expect(stats.promoted).toBe(1);
    expect(givebutterClientMock.getTransaction).not.toHaveBeenCalled();
    expect(processPaymentMock).toHaveBeenCalledWith(
      expect.objectContaining({ db: dbMock }),
      expect.objectContaining({
        event: "transaction.succeeded",
        data: expect.objectContaining({ id: "txn-pending", payment_method: "ach" }),
      }),
      "org-1",
    );
  });

  it("fetches transaction detail before promoting when list payload lacks line_items", async () => {
    const lineItems = [
      {
        type: "item",
        description: "Camp dues",
        price: 100,
        discount: 0,
        total: 100,
        quantity: 1,
      },
    ];
    givebutterClientMock.getTransactions.mockResolvedValue({
      data: [
        {
          id: "txn-pending",
          amount: 100,
          status: "succeeded",
          email: "m@camp.test",
          payment_method: "ach",
          created_at: "2026-01-08T12:00:00.000Z",
          transactions: [{ id: "txn-pending", amount: 100, line_items: [] }],
        },
      ],
    });
    givebutterClientMock.getTransaction.mockResolvedValue({
      id: "txn-pending",
      amount: 100,
      status: "succeeded",
      email: "m@camp.test",
      payment_method: "ach",
      created_at: "2026-01-08T12:00:00.000Z",
      transactions: [{ id: "txn-pending", amount: 100, line_items: lineItems }],
    });
    dbMock.query.payments.findMany.mockResolvedValue([
      { id: "pay-1", givebutterTransactionId: "txn-pending", paymentStatus: "pending" },
    ]);

    const stats = await reconcileOrgGivebutter("org-1", "gb-key");
    expect(stats.promoted).toBe(1);
    expect(givebutterClientMock.getTransaction).toHaveBeenCalledWith("txn-pending");
  });

  it("skips promotion when detail still lacks email or line_items", async () => {
    givebutterClientMock.getTransactions.mockResolvedValue({
      data: [
        {
          id: "txn-pending",
          amount: 100,
          status: "succeeded",
          payment_method: "ach",
          created_at: "2026-01-08T12:00:00.000Z",
          transactions: [{ id: "txn-pending", amount: 100, line_items: [] }],
        },
      ],
    });
    givebutterClientMock.getTransaction.mockResolvedValue({
      id: "txn-pending",
      amount: 100,
      status: "succeeded",
      payment_method: "ach",
      created_at: "2026-01-08T12:00:00.000Z",
      transactions: [{ id: "txn-pending", amount: 100, line_items: [] }],
    });
    dbMock.query.payments.findMany.mockResolvedValue([
      { id: "pay-1", givebutterTransactionId: "txn-pending", paymentStatus: "pending" },
    ]);

    const stats = await reconcileOrgGivebutter("org-1", "gb-key");
    expect(stats.promoted).toBe(0);
    expect(processPaymentMock).not.toHaveBeenCalled();
    expect(stats.itemErrors).toBe(1);
    expect(logWarningMock).toHaveBeenCalledWith(
      "Skipping pending promotion — transaction lacks email or line_items",
      expect.objectContaining({
        extra: expect.objectContaining({ transactionId: "txn-pending" }),
      }),
    );
  });

  it("does not count a failed promotion as promoted", async () => {
    const lineItems = [
      {
        type: "item",
        description: "Camp dues",
        price: 100,
        discount: 0,
        total: 100,
        quantity: 1,
      },
    ];
    givebutterClientMock.getTransactions.mockResolvedValue({
      data: [
        {
          id: "txn-pending",
          amount: 100,
          status: "succeeded",
          email: "m@camp.test",
          payment_method: "ach",
          created_at: "2026-01-08T12:00:00.000Z",
          transactions: [{ id: "txn-pending", amount: 100, line_items: lineItems }],
        },
      ],
    });
    dbMock.query.payments.findMany.mockResolvedValue([
      { id: "pay-1", givebutterTransactionId: "txn-pending", paymentStatus: "pending" },
    ]);
    processPaymentMock.mockResolvedValue({ success: false, error: "Profile not found for payer" });

    const stats = await reconcileOrgGivebutter("org-1", "gb-key");
    expect(stats.promoted).toBe(0);
    expect(stats.itemErrors).toBe(1);
    expect(logErrorMock).toHaveBeenCalled();
  });

  it("enqueues givebutter_refund when Givebutter shows a refund on a succeeded local payment", async () => {
    givebutterClientMock.getTransactions.mockResolvedValue({
      data: [
        {
          id: "txn-ref",
          amount: 40,
          status: "succeeded",
          created_at: "2026-01-08T12:00:00.000Z",
          transactions: [{ id: "txn-ref", amount: 40, refunded: true, refunded_at: "2026-01-08T13:00:00.000Z" }],
        },
      ],
    });
    dbMock.query.payments.findMany.mockResolvedValue([
      { id: "pay-2", givebutterTransactionId: "txn-ref", paymentStatus: "succeeded" },
    ]);

    const stats = await reconcileOrgGivebutter("org-1", "gb-key");
    expect(stats.refundsEnqueued).toBe(1);
    expect(enqueueMock).toHaveBeenCalledWith(
      "givebutter_refund",
      expect.objectContaining({ type: "givebutter_refund", transactionId: "txn-ref", orgId: "org-1" }),
    );
  });

  it("alerts once on unmatched transactions and never calls processGivebutterPayment", async () => {
    givebutterClientMock.getTransactions.mockResolvedValue({
      data: [{ id: "txn-miss", amount: 10, status: "succeeded", created_at: "2026-01-08T12:00:00.000Z" }],
    });
    dbMock.query.payments.findMany.mockResolvedValue([]);

    const stats = await reconcileOrgGivebutter("org-1", "gb-key");
    expect(stats.unmatched).toBe(1);
    expect(processPaymentMock).not.toHaveBeenCalled();
    expect(logWarningMock).toHaveBeenCalledWith(
      "Givebutter transaction has no local payment row",
      expect.objectContaining({
        extra: expect.objectContaining({ tag: "gb.transaction.no_local_payment" }),
      }),
    );
  });

  it("does not re-alert when the marker insert conflicts", async () => {
    givebutterClientMock.getTransactions.mockResolvedValue({
      data: [{ id: "txn-miss", amount: 10, status: "succeeded", created_at: "2026-01-08T12:00:00.000Z" }],
    });
    dbMock.query.payments.findMany.mockResolvedValue([]);
    dbMock.insertReturning.mockResolvedValue([]);

    const stats = await reconcileOrgGivebutter("org-1", "gb-key");
    expect(stats.unmatched).toBe(0);
    expect(logWarningMock).not.toHaveBeenCalled();
  });

  it("filters the lookback window client-side (after is a cursor)", async () => {
    givebutterClientMock.getTransactions.mockResolvedValue({
      data: [
        { id: "txn-new", amount: 1, status: "succeeded", created_at: "2026-01-08T12:00:00.000Z" },
        { id: "txn-old", amount: 1, status: "succeeded", created_at: "2025-12-01T12:00:00.000Z" },
      ],
    });
    dbMock.query.payments.findMany.mockResolvedValue([]);

    await reconcileOrgGivebutter("org-1", "gb-key", { nowMs: Date.parse("2026-01-09T12:00:00.000Z") });
    expect(givebutterClientMock.getTransactions).toHaveBeenCalledWith({ limit: 100 });
    expect(dbMock.query.payments.findMany).toHaveBeenCalled();
  });

  it("alerts when a mapped campaign is no longer active", async () => {
    dbMock.query.givebutterTierMappings.findMany.mockResolvedValue([{ campaignId: "camp-1" }]);
    givebutterClientMock.getCampaigns.mockResolvedValue({
      data: [{ id: "camp-1", title: "Old", is_active: false }],
    });
    givebutterClientMock.getTransactions.mockResolvedValue({ data: [] });

    const stats = await reconcileOrgGivebutter("org-1", "gb-key");
    expect(stats.inactiveCampaigns).toBe(1);
    expect(logWarningMock).toHaveBeenCalledWith(
      "Givebutter campaign in tier mappings is no longer active",
      expect.objectContaining({
        extra: expect.objectContaining({ tag: "gb.campaign.inactive_mapped", campaignId: "camp-1" }),
      }),
    );
  });
});

describe("runGivebutterReconciliation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resolveSecretsMock.mockResolvedValue({ apiKey: "gb-key", webhookSecret: "sec" });
    dbMock.query.givebutterIntegrations.findMany.mockResolvedValue([
      {
        orgId: "org-1",
        apiKey: "",
        webhookSecret: "",
        credentialsVaultId: "vault-1",
        isActive: true,
      },
    ]);
    dbMock.query.givebutterTierMappings.findMany.mockResolvedValue([]);
    dbMock.insertReturning.mockResolvedValue([{ markerKey: "x" }]);
    givebutterClientMock.getCampaigns.mockResolvedValue({ data: [] });
    givebutterClientMock.getTransactions.mockResolvedValue({ data: [] });
  });

  it("runs each active integration and isolates org failures", async () => {
    dbMock.query.givebutterIntegrations.findMany.mockResolvedValue([
      { orgId: "org-ok", apiKey: "", webhookSecret: "", credentialsVaultId: null, isActive: true },
      { orgId: "org-bad", apiKey: "", webhookSecret: "", credentialsVaultId: null, isActive: true },
    ]);
    resolveSecretsMock
      .mockResolvedValueOnce({ apiKey: "k1", webhookSecret: "s" })
      .mockResolvedValueOnce({ apiKey: "k2", webhookSecret: "s" });
    givebutterClientMock.getTransactions
      .mockResolvedValueOnce({ data: [] })
      .mockRejectedValueOnce(new Error("gb down"));

    const stats = await runGivebutterReconciliation();
    expect(stats.orgs).toBe(2);
    expect(stats.orgErrors).toBe(1);
  });

  it("counts empty API keys as org errors", async () => {
    resolveSecretsMock.mockResolvedValue({ apiKey: "", webhookSecret: "s" });

    const stats = await runGivebutterReconciliation();
    expect(stats.orgs).toBe(1);
    expect(stats.orgErrors).toBe(1);
    expect(logWarningMock).toHaveBeenCalledWith(
      "Active Givebutter integration has empty API key; skipping",
      expect.objectContaining({
        extra: expect.objectContaining({ orgId: "org-1" }),
      }),
    );
  });
});
