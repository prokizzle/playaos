import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface EqCondition {
  type: "eq";
  left: unknown;
  right: unknown;
}

interface InArrayCondition {
  type: "inArray";
  left: unknown;
  values: unknown[];
}

interface AndCondition {
  type: "and";
  conditions: Condition[];
}

type Condition = EqCondition | InArrayCondition | AndCondition;

const dbMock = vi.hoisted(() => ({
  query: {
    payments: {
      findMany: vi.fn(),
    },
  },
}));

const givebutterClientMock = vi.hoisted(() => ({
  getTransactions: vi.fn(),
}));

const constructedApiKeys = vi.hoisted((): string[] => []);

const schemaMock = vi.hoisted(() => ({
  payments: {
    amount: "payments.amount",
    givebutterTransactionId: "payments.givebutterTransactionId",
    orgId: "payments.orgId",
  },
}));

const drizzleMock = vi.hoisted(() => ({
  and: vi.fn((...conditions: Condition[]): Condition => ({ type: "and", conditions })),
  eq: vi.fn((left: unknown, right: unknown): Condition => ({ type: "eq", left, right })),
  inArray: vi.fn((left: unknown, values: unknown[]): Condition => ({ type: "inArray", left, values })),
}));

vi.mock("@playa-os/db/client", () => ({ dbAdmin: dbMock }));
vi.mock("@playa-os/db/schema", () => schemaMock);
vi.mock("drizzle-orm", () => drizzleMock);
vi.mock("@playa-os/portal-data/givebutter/client", () => ({
  GivebutterClient: vi.fn(function GivebutterClient(apiKey: string) {
    constructedApiKeys.push(apiKey);
    return givebutterClientMock;
  }),
}));

import { reconcileTransactions } from "./reconciliation";

function flattenConditions(condition: Condition): Condition[] {
  if (condition.type !== "and") return [condition];
  return condition.conditions.flatMap(flattenConditions);
}

describe("reconcileTransactions", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-02T12:00:00.000Z"));
  });

  afterEach(() => {
    constructedApiKeys.length = 0;
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it("scopes local payment lookup to the org and classifies matches, mismatches, and missing transactions", async () => {
    givebutterClientMock.getTransactions.mockResolvedValue({
      data: [
        { id: "txn-match", amount: 50, status: "succeeded", created_at: "2026-01-02T11:00:00.000Z" },
        { id: "txn-rounding", amount: 100, status: "succeeded", created_at: "2026-01-02T11:01:00.000Z" },
        { id: "txn-mismatch", amount: 75, status: "succeeded", created_at: "2026-01-02T11:02:00.000Z" },
        { id: "txn-missing", amount: 20, status: "succeeded", created_at: "2026-01-02T11:03:00.000Z" },
      ],
    });
    dbMock.query.payments.findMany.mockResolvedValue([
      { givebutterTransactionId: "txn-match", amount: "50.00" },
      { givebutterTransactionId: "txn-rounding", amount: "100.009" },
      { givebutterTransactionId: "txn-mismatch", amount: "76.25" },
    ]);

    await expect(reconcileTransactions("org-1", "gb-key")).resolves.toEqual({
      orgId: "org-1",
      matched: 2,
      mismatched: [{ transactionId: "txn-mismatch", givebutterAmount: 75, localAmount: 76.25 }],
      missing: [{ transactionId: "txn-missing", amount: 20 }],
    });

    expect(constructedApiKeys).toEqual(["gb-key"]);
    // `after` is a Givebutter pagination cursor, not a time filter, so the
    // window must be enforced client-side — the request carries no `after`.
    expect(givebutterClientMock.getTransactions).toHaveBeenCalledWith({ limit: 100 });
    expect(dbMock.query.payments.findMany).toHaveBeenCalledWith({
      where: {
        type: "and",
        conditions: [
          {
            type: "inArray",
            left: "payments.givebutterTransactionId",
            values: ["txn-match", "txn-rounding", "txn-mismatch", "txn-missing"],
          },
          { type: "eq", left: "payments.orgId", right: "org-1" },
        ],
      },
      columns: { amount: true, givebutterTransactionId: true },
    });
  });

  it("enforces the lookback window — transactions older than the window are excluded before the local query", async () => {
    // System time is 12:00 and the window is 2h, so the cutoff is 10:00.
    givebutterClientMock.getTransactions.mockResolvedValue({
      data: [
        { id: "txn-recent", amount: 40, status: "succeeded", created_at: "2026-01-02T11:30:00.000Z" },
        { id: "txn-stale", amount: 90, status: "succeeded", created_at: "2026-01-02T09:30:00.000Z" },
      ],
    });
    dbMock.query.payments.findMany.mockResolvedValue([]);

    const result = await reconcileTransactions("org-1", "gb-key");

    // The stale transaction (2.5h old, outside the 2h window) is dropped entirely.
    expect(result).toEqual({
      orgId: "org-1",
      matched: 0,
      mismatched: [],
      missing: [{ transactionId: "txn-recent", amount: 40 }],
    });

    // Only the in-window id reaches the local payment lookup.
    expect(dbMock.query.payments.findMany).toHaveBeenCalledWith({
      where: {
        type: "and",
        conditions: [
          { type: "inArray", left: "payments.givebutterTransactionId", values: ["txn-recent"] },
          { type: "eq", left: "payments.orgId", right: "org-1" },
        ],
      },
      columns: { amount: true, givebutterTransactionId: true },
    });
  });

  it("skips the local query when every transaction falls outside the window", async () => {
    givebutterClientMock.getTransactions.mockResolvedValue({
      data: [{ id: "txn-old", amount: 10, status: "succeeded", created_at: "2026-01-02T08:00:00.000Z" }],
    });

    await expect(reconcileTransactions("org-1", "gb-key")).resolves.toEqual({
      orgId: "org-1",
      matched: 0,
      mismatched: [],
      missing: [],
    });

    expect(dbMock.query.payments.findMany).not.toHaveBeenCalled();
  });

  it("skips local payment queries when Givebutter returns no transactions", async () => {
    givebutterClientMock.getTransactions.mockResolvedValue({ data: [] });

    await expect(reconcileTransactions("org-1", "gb-key")).resolves.toEqual({
      orgId: "org-1",
      matched: 0,
      mismatched: [],
      missing: [],
    });

    expect(dbMock.query.payments.findMany).not.toHaveBeenCalled();
  });

  it("keeps the org filter alongside the transaction id filter in the local payment query", async () => {
    givebutterClientMock.getTransactions.mockResolvedValue({
      data: [{ id: "txn-1", amount: 50, status: "succeeded", created_at: "2026-01-02T11:00:00.000Z" }],
    });
    dbMock.query.payments.findMany.mockResolvedValue([]);

    await reconcileTransactions("org-1", "gb-key");

    const where = dbMock.query.payments.findMany.mock.calls[0]?.[0]?.where as Condition | undefined;
    expect(where).toBeDefined();
    if (where) {
      expect(flattenConditions(where)).toEqual(
        expect.arrayContaining([
          { type: "inArray", left: "payments.givebutterTransactionId", values: ["txn-1"] },
          { type: "eq", left: "payments.orgId", right: "org-1" },
        ]),
      );
    }
  });
});
