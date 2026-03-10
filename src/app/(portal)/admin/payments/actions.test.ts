import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

// Mock logger
vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
}));

// Mock analytics
vi.mock("@/lib/analytics", () => ({
  EVENTS: {
    MANUAL_PAYMENT_RECORDED: "Manual Payment Recorded",
    FEE_TIER_ASSIGNED: "Fee Tier Assigned",
    DISCOUNT_APPLIED: "Discount Applied",
  },
  track: vi.fn(),
}));

// Mock cache
vi.mock("@/lib/cache", () => ({
  invalidate: {
    adminPayments: vi.fn(),
    adminProfiles: vi.fn(),
  },
}));

// Mock auth roles
vi.mock("@/lib/auth/roles", () => ({
  hasAdminRole: vi.fn().mockResolvedValue(true),
}));

// Mock Clerk auth
vi.mock("@/lib/auth/clerk", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-user",
    userId: "admin-user",
    clerkUserId: "clerk-admin",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "admin@test.com",
  }),
}));

// Mock contracts
vi.mock("@/lib/contracts", () => ({
  assertApplicationProfileSync: vi.fn(),
  assertValidProfileTransition: vi.fn(),
}));

// Drizzle mock helpers
const mockInsertValues = vi.fn();
const mockInsertReturning = vi.fn();
const mockInsertOnConflictDoUpdate = vi.fn();
const mockFindFirst = vi.fn();
const mockSelectFrom = vi.fn();
const mockExecute = vi.fn();
const mockUpdateWhere = vi.fn();

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      profiles: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
      },
    },
    insert: () => ({
      values: (...args: unknown[]) => {
        mockInsertValues(...args);
        return {
          returning: mockInsertReturning,
          onConflictDoUpdate: mockInsertOnConflictDoUpdate,
        };
      },
    }),
    update: () => ({
      set: () => ({ where: mockUpdateWhere }),
    }),
    select: vi.fn(() => ({
      from: (...args: unknown[]) => {
        mockSelectFrom(...args);
        // biome-ignore lint/suspicious/noExplicitAny: mock chain builder
        const chain: Record<string, any> = {};
        chain.from = vi.fn(() => chain);
        chain.leftJoin = vi.fn(() => chain);
        chain.where = vi.fn(() => chain);
        chain.orderBy = vi.fn(() => Promise.resolve([]));
        // biome-ignore lint/suspicious/noThenProperty: mock thenable
        chain.then = (resolve: (val: unknown) => void) => Promise.resolve([]).then(resolve);
        return chain;
      },
    })),
    execute: (...args: unknown[]) => mockExecute(...args),
  },
}));

import { invalidate } from "@/lib/cache";

import { applyDiscount, assignFeeTier, exportForMonarch, getPaymentSummary, recordManualPayment } from "./actions";

// ── Helpers ─────────────────────────────────────────────────────────────────

function buildFormData(overrides: Record<string, string> = {}) {
  const fd = new FormData();
  fd.set("user_id", overrides.user_id ?? "payer-1");
  fd.set("paid_for_user_id", overrides.paid_for_user_id ?? "");
  fd.set("amount", overrides.amount ?? "250");
  fd.set("method", overrides.method ?? "check");
  fd.set("notes", overrides.notes ?? "Manual payment");
  return fd;
}

// ── Tests ─────────────────────────────────────────────────────────────────

describe("recordManualPayment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertReturning.mockResolvedValue([{ id: "pay-1" }]);
    mockInsertOnConflictDoUpdate.mockResolvedValue(undefined);
    mockInsertValues.mockReturnValue(undefined);
    mockFindFirst.mockResolvedValue({ status: "approved" });
    mockExecute.mockResolvedValue({ rows: [{ get_payment_status: "paid" }] });
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("inserts a payment and returns success", async () => {
    mockFindFirst.mockResolvedValue({ status: "active" }); // not approved, no activation needed
    mockExecute.mockResolvedValue({ rows: [{ get_payment_status: "unpaid" }] });

    const result = await recordManualPayment(buildFormData());

    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalled();
    expect(invalidate.adminPayments).toHaveBeenCalled();
    expect(invalidate.adminProfiles).toHaveBeenCalled();
  });

  it("returns error when payment insert fails (returning empty)", async () => {
    mockInsertReturning.mockResolvedValue([]); // no payment returned

    const result = await recordManualPayment(buildFormData());

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to record payment");
    expect(invalidate.adminPayments).not.toHaveBeenCalled();
  });

  it("creates dues_payment when paying for another user", async () => {
    mockFindFirst.mockResolvedValue({ status: "active" });
    mockExecute.mockResolvedValue({ rows: [{ get_payment_status: "paid" }] });

    const fd = buildFormData({ paid_for_user_id: "recipient-2" });
    const result = await recordManualPayment(fd);

    expect(result.success).toBe(true);
    // insert called twice: once for payments, once for duesPayments
    expect(mockInsertValues).toHaveBeenCalledTimes(2);
  });

  it("activates member when approved + paid", async () => {
    mockFindFirst.mockResolvedValue({ status: "approved" });
    mockExecute.mockResolvedValue({ rows: [{ get_payment_status: "paid" }] });

    const result = await recordManualPayment(buildFormData());

    expect(result.success).toBe(true);
    expect(mockUpdateWhere).toHaveBeenCalled();
  });

  it("does not activate member when not approved", async () => {
    mockFindFirst.mockResolvedValue({ status: "active" });
    mockExecute.mockResolvedValue({ rows: [{ get_payment_status: "paid" }] });

    const result = await recordManualPayment(buildFormData());

    expect(result.success).toBe(true);
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });
});

describe("getPaymentSummary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns aggregated payment summary", async () => {
    const { db } = await import("@/lib/drizzle");
    vi.mocked(db.select).mockReturnValueOnce({
      from: vi.fn().mockResolvedValue([
        { amountOwed: "250", amountPaid: "250", balance: "0", paymentStatus: "paid" },
        { amountOwed: "250", amountPaid: "0", balance: "250", paymentStatus: "unpaid" },
        { amountOwed: "250", amountPaid: "100", balance: "150", paymentStatus: "partial" },
      ]),
    } as never);

    const result = await getPaymentSummary();

    expect(result).toEqual({
      totalUsers: 3,
      totalOwed: 750,
      totalPaid: 350,
      totalBalance: 400,
      paidCount: 1,
      partialCount: 1,
      unpaidCount: 1,
    });
  });

  it("returns null when query fails", async () => {
    const { db } = await import("@/lib/drizzle");
    vi.mocked(db.select).mockReturnValueOnce({
      from: vi.fn().mockResolvedValue(null),
    } as never);

    const result = await getPaymentSummary();

    expect(result).toBeNull();
  });

  it("returns zeros for empty data", async () => {
    const { db } = await import("@/lib/drizzle");
    vi.mocked(db.select).mockReturnValueOnce({
      from: vi.fn().mockResolvedValue([]),
    } as never);

    const result = await getPaymentSummary();

    expect(result).toEqual({
      totalUsers: 0,
      totalOwed: 0,
      totalPaid: 0,
      totalBalance: 0,
      paidCount: 0,
      partialCount: 0,
      unpaidCount: 0,
    });
  });
});

describe("assignFeeTier", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertValues.mockReturnValue(undefined);
    mockInsertOnConflictDoUpdate.mockResolvedValue(undefined);
  });

  it("upserts fee assignment and invalidates cache", async () => {
    const result = await assignFeeTier("user-1", "tier-1", "admin-1");

    expect(result.success).toBe(true);
    expect(mockInsertOnConflictDoUpdate).toHaveBeenCalled();
    expect(invalidate.adminPayments).toHaveBeenCalled();
  });

  it("returns error when upsert fails", async () => {
    mockInsertOnConflictDoUpdate.mockRejectedValueOnce(new Error("Constraint violation"));

    const result = await assignFeeTier("user-1", "tier-1", "admin-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Constraint violation");
    expect(invalidate.adminPayments).not.toHaveBeenCalled();
  });

  it("passes fee_type through to upsert", async () => {
    await assignFeeTier("user-1", "tier-1", "admin-1", "addon");

    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ feeType: "addon" }));
  });
});

describe("applyDiscount", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertValues.mockReturnValue(undefined);
    mockInsertOnConflictDoUpdate.mockResolvedValue(undefined);
  });

  it("inserts discount and invalidates cache", async () => {
    const result = await applyDiscount("user-1", "discount-1", "admin-1");

    expect(result.success).toBe(true);
    expect(invalidate.adminPayments).toHaveBeenCalled();
  });

  it("returns friendly error for duplicate discount (23505)", async () => {
    // applyDiscount uses insert without onConflictDoUpdate, catches errors
    mockInsertValues.mockImplementationOnce(() => {
      throw new Error("23505 unique constraint violation");
    });

    const result = await applyDiscount("user-1", "discount-1", "admin-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("This discount has already been applied");
    expect(invalidate.adminPayments).not.toHaveBeenCalled();
  });

  it("returns raw error for other insert errors", async () => {
    mockInsertValues.mockImplementationOnce(() => {
      throw new Error("Database connection error");
    });

    const result = await applyDiscount("user-1", "discount-1", "admin-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Database connection error");
  });
});

describe("exportForMonarch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns CSV with header and payment rows", async () => {
    const { db } = await import("@/lib/drizzle");

    // First select: payment rows, second: fee assignments
    const mockSelect = vi.mocked(db.select);
    mockSelect
      .mockReturnValueOnce({
        from: vi.fn(() => ({
          leftJoin: vi.fn(() => ({
            where: vi.fn(() => ({
              orderBy: vi.fn().mockResolvedValue([
                {
                  id: "pay-1",
                  userId: "user-1",
                  amount: "250.00",
                  paymentDate: "2024-08-01T00:00:00Z",
                  paymentMethod: "stripe",
                  profileName: "Alice Smith",
                  profileEmail: "alice@example.com",
                },
              ]),
            })),
          })),
        })),
      } as never)
      .mockReturnValueOnce({
        from: vi.fn(() => ({
          leftJoin: vi.fn(() => ({
            where: vi.fn().mockResolvedValue([{ userId: "user-1", tierName: "Standard" }]),
          })),
        })),
      } as never);

    const csv = await exportForMonarch();

    expect(csv).toContain("Date,Merchant,Category,Amount");
    expect(csv).toContain("Alice Smith");
    expect(csv).toContain("250.00");
  });
});
