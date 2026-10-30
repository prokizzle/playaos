import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockFeeInsertValues,
  mockFeeOnConflictDoUpdate,
  mockDiscountInsertValues,
  mockDiscountOnConflictDoNothing,
  mockDiscountReturning,
  mockTxExecute,
  mockTransaction,
  mockGetDefaultOrgId,
} = vi.hoisted(() => ({
  mockFeeInsertValues: vi.fn(),
  mockFeeOnConflictDoUpdate: vi.fn(),
  mockDiscountInsertValues: vi.fn(),
  mockDiscountOnConflictDoNothing: vi.fn(),
  mockDiscountReturning: vi.fn(),
  mockTxExecute: vi.fn(),
  mockTransaction: vi.fn(),
  mockGetDefaultOrgId: vi.fn(),
}));

const schemaMock = vi.hoisted(() => ({
  feeAssignments: {
    orgId: "feeAssignments.orgId",
    userId: "feeAssignments.userId",
    feeType: "feeAssignments.feeType",
    year: "feeAssignments.year",
    eventId: "feeAssignments.eventId",
  },
  discountsApplied: {
    id: "discountsApplied.id",
    orgId: "discountsApplied.orgId",
    userId: "discountsApplied.userId",
    year: "discountsApplied.year",
    discountCodeId: "discountsApplied.discountCodeId",
    eventId: "discountsApplied.eventId",
  },
}));

vi.mock("@playa-os/db/schema", () => schemaMock);
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    transaction: mockTransaction,
  },
}));
vi.mock("@playa-os/portal-auth/context", () => ({
  getDefaultOrgId: mockGetDefaultOrgId,
}));

import { applyUserFeeAssignment, updateUserFees } from "./fee-assignment-updater";

const ORG_ID = "org-1";
const USER_ID = "user-1";
const FEE_TIER_ID = "tier-rv-50";
const DISCOUNT_ID = "discount-1";

function createTx() {
  return {
    insert: vi.fn((table: unknown) => {
      if (table === schemaMock.feeAssignments) {
        return {
          values: (values: unknown) => {
            mockFeeInsertValues(values);
            return {
              onConflictDoUpdate: (conflict: unknown) => {
                mockFeeOnConflictDoUpdate(conflict);
                return Promise.resolve();
              },
            };
          },
        };
      }

      return {
        values: (values: unknown) => {
          mockDiscountInsertValues(values);
          return {
            onConflictDoNothing: (conflict: unknown) => {
              mockDiscountOnConflictDoNothing(conflict);
              return { returning: () => mockDiscountReturning() };
            },
          };
        },
      };
    }),
    execute: mockTxExecute,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-08-17T00:00:00.000Z"));
  vi.clearAllMocks();
  mockDiscountReturning.mockResolvedValue([]);
  mockTxExecute.mockResolvedValue(undefined);
  mockGetDefaultOrgId.mockResolvedValue("default-org");
  mockTransaction.mockImplementation(async (fn: (tx: ReturnType<typeof createTx>) => Promise<unknown>) =>
    fn(createTx()),
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe("applyUserFeeAssignment", () => {
  it("upserts the fee assignment scoped to org, user, and fee type", async () => {
    const tx = createTx();

    await applyUserFeeAssignment(tx as never, USER_ID, FEE_TIER_ID, null, "addon", ORG_ID);

    expect(mockFeeInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: ORG_ID,
        userId: USER_ID,
        feeTierId: FEE_TIER_ID,
        feeType: "addon",
        year: 2026,
      }),
    );
    expect(mockFeeOnConflictDoUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        target: [
          schemaMock.feeAssignments.orgId,
          schemaMock.feeAssignments.userId,
          schemaMock.feeAssignments.year,
          schemaMock.feeAssignments.feeType,
        ],
        targetWhere: expect.anything(),
        set: expect.objectContaining({ feeTierId: FEE_TIER_ID }),
      }),
    );
    expect(mockDiscountInsertValues).not.toHaveBeenCalled();
    expect(mockTxExecute).not.toHaveBeenCalled();
  });

  it("records a new discount application and increments usage", async () => {
    const tx = createTx();
    mockDiscountReturning.mockResolvedValueOnce([{ id: "applied-1" }]);

    await applyUserFeeAssignment(tx as never, USER_ID, FEE_TIER_ID, DISCOUNT_ID, "base", ORG_ID);

    expect(mockDiscountInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: ORG_ID,
        userId: USER_ID,
        discountCodeId: DISCOUNT_ID,
        year: 2026,
      }),
    );
    expect(mockDiscountOnConflictDoNothing).toHaveBeenCalledWith({
      target: [
        schemaMock.discountsApplied.orgId,
        schemaMock.discountsApplied.userId,
        schemaMock.discountsApplied.year,
        schemaMock.discountsApplied.discountCodeId,
      ],
      where: expect.anything(),
    });
    expect(mockTxExecute).toHaveBeenCalledOnce();
  });

  it("skips discount usage increment when the discount was already applied", async () => {
    const tx = createTx();
    mockDiscountReturning.mockResolvedValueOnce([]);

    await applyUserFeeAssignment(tx as never, USER_ID, FEE_TIER_ID, DISCOUNT_ID, "base", ORG_ID);

    expect(mockDiscountInsertValues).toHaveBeenCalledOnce();
    expect(mockTxExecute).not.toHaveBeenCalled();
  });
});

describe("updateUserFees", () => {
  it("runs applyUserFeeAssignment inside a transaction with the provided orgId", async () => {
    const tx = createTx();
    mockTransaction.mockImplementationOnce(async (fn: (innerTx: typeof tx) => Promise<unknown>) => fn(tx));

    await updateUserFees(USER_ID, FEE_TIER_ID, null, "addon", { orgId: ORG_ID });

    expect(mockTransaction).toHaveBeenCalledOnce();
    expect(mockFeeInsertValues).toHaveBeenCalledWith(expect.objectContaining({ orgId: ORG_ID, feeType: "addon" }));
    expect(mockGetDefaultOrgId).not.toHaveBeenCalled();
  });

  it("falls back to getDefaultOrgId when orgId is omitted", async () => {
    await updateUserFees(USER_ID, FEE_TIER_ID, null);

    expect(mockGetDefaultOrgId).toHaveBeenCalledOnce();
    expect(mockFeeInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "default-org", feeType: "base" }),
    );
  });
});
