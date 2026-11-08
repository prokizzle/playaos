import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockFeeInsertValues,
  mockFeeOnConflictDoUpdate,
  mockDiscountInsertValues,
  mockDiscountOnConflictDoNothing,
  mockDiscountReturning,
  mockTxExecute,
  mockTransaction,
} = vi.hoisted(() => ({
  mockFeeInsertValues: vi.fn(),
  mockFeeOnConflictDoUpdate: vi.fn(),
  mockDiscountInsertValues: vi.fn(),
  mockDiscountOnConflictDoNothing: vi.fn(),
  mockDiscountReturning: vi.fn(),
  mockTxExecute: vi.fn(),
  mockTransaction: vi.fn(),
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
vi.mock("@playa-os/portal-infra/errors/errors", () => ({
  ValidationError: class ValidationError extends Error {},
}));

import { applyUserFeeAssignment, EVENT_DISCOUNT_REFUSED, updateUserFees } from "./fee-assignment-updater";

const ORG_ID = "org-1";
const USER_ID = "user-1";
const FEE_TIER_ID = "tier-rv-50";
const DISCOUNT_ID = "discount-1";
const EVENT_A = "evt-a";
const ANNUAL_2031 = { year: 2031 };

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
  vi.clearAllMocks();
  mockDiscountReturning.mockReset().mockResolvedValue([]);
  mockTxExecute.mockReset().mockResolvedValue(undefined);
  mockTransaction
    .mockReset()
    .mockImplementation(async (fn: (tx: ReturnType<typeof createTx>) => Promise<unknown>) => fn(createTx()));
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("applyUserFeeAssignment", () => {
  it("writes the annual scope year, never the clock, on the annual conflict target", async () => {
    // Arrange
    const tx = createTx();

    // Act
    await applyUserFeeAssignment(tx as never, USER_ID, FEE_TIER_ID, null, "addon", ORG_ID, ANNUAL_2031);

    // Assert
    expect(mockFeeInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: ORG_ID, userId: USER_ID, feeTierId: FEE_TIER_ID, feeType: "addon", year: 2031 }),
    );
    const conflict = mockFeeOnConflictDoUpdate.mock.calls[0][0];
    expect(conflict).toEqual(
      expect.objectContaining({
        target: [
          schemaMock.feeAssignments.orgId,
          schemaMock.feeAssignments.userId,
          schemaMock.feeAssignments.year,
          schemaMock.feeAssignments.feeType,
        ],
        set: expect.objectContaining({ feeTierId: FEE_TIER_ID }),
      }),
    );
    expect(new PgDialect().sqlToQuery(conflict.targetWhere).sql).toContain("is null");
    expect(new PgDialect().sqlToQuery(conflict.setWhere).params).toContain(ORG_ID);
    expect(mockDiscountInsertValues).not.toHaveBeenCalled();
    expect(mockTxExecute).not.toHaveBeenCalled();
  });

  it("writes an event row with year NULL on the event conflict target", async () => {
    // Arrange
    const tx = createTx();

    // Act
    await applyUserFeeAssignment(tx as never, USER_ID, FEE_TIER_ID, null, "addon", ORG_ID, {
      year: 2031,
      eventId: EVENT_A,
    });

    // Assert
    expect(mockFeeInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: ORG_ID, userId: USER_ID, eventId: EVENT_A, year: null, feeType: "addon" }),
    );
    const conflict = mockFeeOnConflictDoUpdate.mock.calls[0][0];
    expect(conflict.target).toEqual([
      schemaMock.feeAssignments.orgId,
      schemaMock.feeAssignments.eventId,
      schemaMock.feeAssignments.userId,
      schemaMock.feeAssignments.feeType,
    ]);
    expect(new PgDialect().sqlToQuery(conflict.targetWhere).sql).toContain("is not null");
    expect(new PgDialect().sqlToQuery(conflict.setWhere).params).toContain(ORG_ID);
  });

  it("refuses a discount on an event scope before writing", async () => {
    // Arrange
    const tx = createTx();

    // Act
    const write = applyUserFeeAssignment(tx as never, USER_ID, FEE_TIER_ID, DISCOUNT_ID, "base", ORG_ID, {
      year: null,
      eventId: EVENT_A,
    });

    // Assert
    await expect(write).rejects.toThrow(EVENT_DISCOUNT_REFUSED);
    expect(mockFeeInsertValues).not.toHaveBeenCalled();
  });

  it("refuses an annual scope without a year", async () => {
    // Arrange
    const tx = createTx();

    // Act
    const write = applyUserFeeAssignment(tx as never, USER_ID, FEE_TIER_ID, null, "base", ORG_ID, { year: null });

    // Assert
    await expect(write).rejects.toThrow("Annual fee scope requires a year");
    expect(mockFeeInsertValues).not.toHaveBeenCalled();
  });

  it("records a new discount application for the scope year and increments usage in the org", async () => {
    // Arrange
    const tx = createTx();
    mockDiscountReturning.mockResolvedValueOnce([{ id: "applied-1" }]);

    // Act
    await applyUserFeeAssignment(tx as never, USER_ID, FEE_TIER_ID, DISCOUNT_ID, "base", ORG_ID, ANNUAL_2031);

    // Assert
    expect(mockDiscountInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: ORG_ID, userId: USER_ID, discountCodeId: DISCOUNT_ID, year: 2031 }),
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
    const usage = new PgDialect().sqlToQuery(mockTxExecute.mock.calls[0][0]);
    expect(usage.sql).toContain("org_id =");
    expect(usage.params).toEqual([DISCOUNT_ID, ORG_ID]);
  });

  it("skips discount usage increment when the discount was already applied", async () => {
    // Arrange
    const tx = createTx();
    mockDiscountReturning.mockResolvedValueOnce([]);

    // Act
    await applyUserFeeAssignment(tx as never, USER_ID, FEE_TIER_ID, DISCOUNT_ID, "base", ORG_ID, ANNUAL_2031);

    // Assert
    expect(mockDiscountInsertValues).toHaveBeenCalledOnce();
    expect(mockTxExecute).not.toHaveBeenCalled();
  });
});

describe("updateUserFees", () => {
  it("runs the scoped write inside a transaction with the provided orgId", async () => {
    // Arrange
    const tx = createTx();
    mockTransaction.mockImplementationOnce(async (fn: (innerTx: typeof tx) => Promise<unknown>) => fn(tx));

    // Act
    await updateUserFees(USER_ID, FEE_TIER_ID, null, "addon", {
      orgId: ORG_ID,
      scope: { year: 2031, eventId: EVENT_A },
    });

    // Assert
    expect(mockTransaction).toHaveBeenCalledOnce();
    expect(mockFeeInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: ORG_ID, feeType: "addon", eventId: EVENT_A, year: null }),
    );
  });

  it("legacy unscoped call (api/member/shelter only) still bills the clock year's annual row", async () => {
    // Arrange
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-03-01T12:00:00Z"));

    // Act
    await updateUserFees(USER_ID, FEE_TIER_ID, null, "addon", { orgId: ORG_ID });

    // Assert
    expect(mockFeeInsertValues).toHaveBeenCalledWith(expect.objectContaining({ orgId: ORG_ID, year: 2031 }));
    expect(mockFeeInsertValues.mock.calls[0][0]).not.toHaveProperty("eventId");
  });
});
