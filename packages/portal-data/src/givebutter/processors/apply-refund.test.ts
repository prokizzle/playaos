import { afterEach, describe, expect, it, vi } from "vitest";

interface EqCondition {
  type: "eq";
  left: unknown;
  right: unknown;
}

interface AndCondition {
  type: "and";
  conditions: Condition[];
}

type Condition = EqCondition | AndCondition;

interface PaymentFixture {
  id: string;
  paymentStatus: string;
  userId: string | null;
  amount: string;
  paymentDate: string | null;
}

interface FindFirstConfig {
  where: (
    paymentsTable: typeof schemaMock.payments,
    operators: { and: typeof drizzleMock.and; eq: typeof drizzleMock.eq },
  ) => Condition;
  columns: Record<string, boolean>;
}

interface UpdateCall {
  table: unknown;
  values: Record<string, unknown>;
  where: Condition;
}

const schemaMock = vi.hoisted(() => ({
  payments: {
    id: "payments.id",
    orgId: "payments.orgId",
    givebutterTransactionId: "payments.givebutterTransactionId",
  },
  duesPayments: {
    paymentId: "duesPayments.paymentId",
    orgId: "duesPayments.orgId",
  },
  bikeRentals: {
    paymentTransactionId: "bikeRentals.paymentTransactionId",
    orgId: "bikeRentals.orgId",
  },
  scholarships: {
    userId: "scholarships.userId",
    status: "scholarships.status",
    year: "scholarships.year",
    orgId: "scholarships.orgId",
  },
  memberAddOns: {
    externalTransactionRef: "memberAddOns.externalTransactionRef",
    orgId: "memberAddOns.orgId",
    status: "memberAddOns.status",
  },
}));

const drizzleMock = vi.hoisted(() => ({
  and: vi.fn((...conditions: Condition[]): Condition => ({ type: "and", conditions })),
  eq: vi.fn((left: unknown, right: unknown): Condition => ({ type: "eq", left, right })),
}));

vi.mock("@playa-os/db/schema", () => schemaMock);
vi.mock("drizzle-orm", () => drizzleMock);

import { applyRefund } from "./apply-refund";

function flattenEqConditions(condition: Condition): EqCondition[] {
  if (condition.type === "eq") return [condition];
  return condition.conditions.flatMap(flattenEqConditions);
}

function expectConditionIncludes(condition: Condition, left: unknown, right: unknown): void {
  expect(flattenEqConditions(condition)).toContainEqual({ type: "eq", left, right });
}

function expectConditionIncludesOrgScope(condition: Condition, orgId: string): void {
  expect(flattenEqConditions(condition)).toEqual(
    expect.arrayContaining([expect.objectContaining({ type: "eq", right: orgId })]),
  );
}

function createDbMock(payment: PaymentFixture | undefined) {
  let findFirstConfig: FindFirstConfig | undefined;
  const updateCalls: UpdateCall[] = [];
  const tx = {
    query: {
      payments: {
        findFirst: vi.fn((config: FindFirstConfig) => {
          findFirstConfig = config;
          return Promise.resolve(payment);
        }),
      },
    },
    update: vi.fn((table: unknown) => ({
      set: (values: Record<string, unknown>) => ({
        where: (where: Condition) => {
          updateCalls.push({ table, values, where });
          return Promise.resolve();
        },
      }),
    })),
  };
  const db = {
    transaction: vi.fn(async (callback: (txArg: typeof tx) => Promise<unknown>) => callback(tx)),
  };

  return { db: db as never, getFindFirstConfig: () => findFirstConfig, updateCalls };
}

describe("applyRefund", () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it("applies a refund by reversing each linked payment artifact within the org", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-02T03:04:05.000Z"));
    const { db, getFindFirstConfig, updateCalls } = createDbMock({
      id: "payment-1",
      paymentStatus: "succeeded",
      userId: "profile-1",
      amount: "125.00",
      paymentDate: "2025-08-29T12:00:00.000Z",
    });

    await expect(applyRefund({ db }, "txn-1", "org-1")).resolves.toEqual({
      success: true,
      paymentId: "payment-1",
    });

    const findFirstConfig = getFindFirstConfig();
    expect(findFirstConfig?.columns).toEqual({
      id: true,
      paymentStatus: true,
      userId: true,
      amount: true,
      paymentDate: true,
    });
    const lookupWhere = findFirstConfig?.where(schemaMock.payments, drizzleMock);
    expect(lookupWhere).toBeDefined();
    if (lookupWhere) {
      expectConditionIncludes(lookupWhere, "payments.givebutterTransactionId", "txn-1");
      expectConditionIncludes(lookupWhere, "payments.orgId", "org-1");
    }

    expect(updateCalls).toHaveLength(5);
    // Add-ons are reversed FIRST (before the already-refunded short-circuit); the rest follow.
    expect(updateCalls.map((call) => call.table)).toEqual([
      schemaMock.memberAddOns,
      schemaMock.payments,
      schemaMock.duesPayments,
      schemaMock.bikeRentals,
      schemaMock.scholarships,
    ]);

    const byTable = (table: unknown): UpdateCall | undefined => updateCalls.find((call) => call.table === table);
    const whereOf = (table: unknown): Condition => byTable(table)?.where ?? { type: "and", conditions: [] };

    expect(byTable(schemaMock.payments)?.values).toEqual({
      paymentStatus: "refunded",
      refundedAt: "2026-01-02T03:04:05.000Z",
    });
    expectConditionIncludes(whereOf(schemaMock.payments), "payments.id", "payment-1");

    expect(byTable(schemaMock.duesPayments)?.values).toEqual({ refunded: true });
    expectConditionIncludes(whereOf(schemaMock.duesPayments), "duesPayments.paymentId", "payment-1");

    expect(byTable(schemaMock.bikeRentals)?.values).toEqual({ status: "cancelled" });
    expectConditionIncludes(whereOf(schemaMock.bikeRentals), "bikeRentals.paymentTransactionId", "txn-1");

    expect(byTable(schemaMock.scholarships)?.values).toEqual({ status: "assigned", usedAt: null });
    expectConditionIncludes(whereOf(schemaMock.scholarships), "scholarships.userId", "profile-1");
    expectConditionIncludes(whereOf(schemaMock.scholarships), "scholarships.status", "used");
    expectConditionIncludes(whereOf(schemaMock.scholarships), "scholarships.year", 2025);

    expect(byTable(schemaMock.memberAddOns)?.values).toEqual({
      status: "refunded",
      refundedAt: "2026-01-02T03:04:05.000Z",
      updatedAt: "2026-01-02T03:04:05.000Z",
    });
    expectConditionIncludes(whereOf(schemaMock.memberAddOns), "memberAddOns.externalTransactionRef", "txn-1");
    expectConditionIncludes(whereOf(schemaMock.memberAddOns), "memberAddOns.status", "purchased");

    for (const call of updateCalls) {
      expectConditionIncludesOrgScope(call.where, "org-1");
    }
  });

  it("skips scholarship reversal when userId is null", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-02T03:04:05.000Z"));
    const { db, updateCalls } = createDbMock({
      id: "payment-1",
      paymentStatus: "succeeded",
      userId: null,
      amount: "125.00",
      paymentDate: "2025-08-29T12:00:00.000Z",
    });

    await expect(applyRefund({ db }, "txn-1", "org-1")).resolves.toEqual({
      success: true,
      paymentId: "payment-1",
    });

    expect(updateCalls).toHaveLength(4);
    expect(updateCalls.map((call) => call.table)).toEqual([
      schemaMock.memberAddOns,
      schemaMock.payments,
      schemaMock.duesPayments,
      schemaMock.bikeRentals,
    ]);
  });

  it("does not mutate any records when the org-scoped payment lookup misses", async () => {
    const { db, updateCalls } = createDbMock(undefined);

    await expect(applyRefund({ db }, "txn-1", "org-1")).resolves.toEqual({
      success: false,
      error: "Payment not found for transaction",
    });

    expect(updateCalls).toHaveLength(0);
  });

  it("still reverses add-ons but short-circuits the other reversals when already refunded", async () => {
    const { db, updateCalls } = createDbMock({
      id: "payment-1",
      paymentStatus: "refunded",
      userId: "profile-1",
      amount: "125.00",
      paymentDate: "2025-08-29T12:00:00.000Z",
    });

    await expect(applyRefund({ db }, "txn-1", "org-1")).resolves.toEqual({
      success: true,
      paymentId: "payment-1",
    });

    // Add-on reversal runs before the already-refunded short-circuit so a replay (or a refund
    // that predated add-on reversal) converges; payment/dues/bike/scholarship are skipped.
    expect(updateCalls).toHaveLength(1);
    expect(updateCalls[0]?.table).toBe(schemaMock.memberAddOns);
    expect(updateCalls[0]?.values).toMatchObject({ status: "refunded" });
  });
});
