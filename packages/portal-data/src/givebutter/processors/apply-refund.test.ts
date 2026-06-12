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

    expect(updateCalls).toHaveLength(4);
    expect(updateCalls.map((call) => call.table)).toEqual([
      schemaMock.payments,
      schemaMock.duesPayments,
      schemaMock.bikeRentals,
      schemaMock.scholarships,
    ]);
    expect(updateCalls[0]?.values).toEqual({
      paymentStatus: "refunded",
      refundedAt: "2026-01-02T03:04:05.000Z",
    });
    expectConditionIncludes(updateCalls[0]?.where ?? { type: "and", conditions: [] }, "payments.id", "payment-1");
    expect(updateCalls[1]?.values).toEqual({ refunded: true });
    expectConditionIncludes(
      updateCalls[1]?.where ?? { type: "and", conditions: [] },
      "duesPayments.paymentId",
      "payment-1",
    );
    expect(updateCalls[2]?.values).toEqual({ status: "cancelled" });
    expectConditionIncludes(
      updateCalls[2]?.where ?? { type: "and", conditions: [] },
      "bikeRentals.paymentTransactionId",
      "txn-1",
    );
    expect(updateCalls[3]?.values).toEqual({ status: "assigned", usedAt: null });
    expectConditionIncludes(
      updateCalls[3]?.where ?? { type: "and", conditions: [] },
      "scholarships.userId",
      "profile-1",
    );
    expectConditionIncludes(updateCalls[3]?.where ?? { type: "and", conditions: [] }, "scholarships.status", "used");
    expectConditionIncludes(updateCalls[3]?.where ?? { type: "and", conditions: [] }, "scholarships.year", 2025);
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

    expect(updateCalls).toHaveLength(3);
    expect(updateCalls.map((call) => call.table)).toEqual([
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

  it("short-circuits already refunded payments without applying duplicate reversals", async () => {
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

    expect(updateCalls).toHaveLength(0);
  });
});
