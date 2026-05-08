import { beforeEach, describe, expect, it, vi } from "vitest";

// Hoisted variables for mocks
const mockRevalidatePath = vi.hoisted(() => vi.fn());
const mockLogError = vi.hoisted(() => vi.fn());
const mockTrack = vi.hoisted(() => vi.fn());
const mockInvalidateAdminPayments = vi.hoisted(() => vi.fn());
const mockInvalidateAdminProfiles = vi.hoisted(() => vi.fn());
const mockHasAdminRole = vi.hoisted(() => vi.fn().mockResolvedValue(true));
const mockRequireOrgContext = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-user",
    userId: "admin-user",
    clerkUserId: "clerk-admin",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "admin@test.com",
  }),
);
const mockAssertApplicationProfileSync = vi.hoisted(() => vi.fn());

// Mock next/cache
vi.mock("next/cache", () => ({ revalidatePath: mockRevalidatePath }));

// Mock logger
vi.mock("@/lib/errors/logger", () => ({
  logError: mockLogError,
}));

// Mock analytics
vi.mock("@/lib/analytics", () => ({
  EVENTS: {
    MANUAL_PAYMENT_RECORDED: "Manual Payment Recorded",
    REFUND_RECORDED: "Refund Recorded",
    FEE_TIER_ASSIGNED: "Fee Tier Assigned",
    DISCOUNT_APPLIED: "Discount Applied",
  },
  track: mockTrack,
}));

// Mock cache
vi.mock("@/lib/cache", () => ({
  invalidate: {
    adminPayments: mockInvalidateAdminPayments,
    adminProfiles: mockInvalidateAdminProfiles,
  },
}));

// Mock auth roles
vi.mock("@/lib/auth/roles", () => ({
  hasAdminRole: mockHasAdminRole,
}));

// Mock Clerk auth
vi.mock("@/lib/auth/clerk", () => ({
  requireOrgContext: mockRequireOrgContext,
}));

// Mock contracts
vi.mock("@/lib/contracts", () => ({
  assertApplicationProfileSync: mockAssertApplicationProfileSync,
  assertValidProfileTransition: vi.fn(),
}));

vi.mock("@/lib/queries/active-year", () => ({
  getActiveYear: vi.fn().mockResolvedValue({ year: 2026 }),
}));

// Drizzle mock helpers - hoisted to ensure availability in vi.mock factory
const {
  mockInsertValues,
  mockInsertReturning,
  mockInsertOnConflictDoUpdate,
  mockFindFirst,
  mockSelectFrom,
  mockSelectRows,
  mockExecute,
  mockUpdateWhere,
} = vi.hoisted(() => ({
  mockInsertValues: vi.fn(),
  mockInsertReturning: vi.fn(),
  mockInsertOnConflictDoUpdate: vi.fn(),
  mockFindFirst: vi.fn(),
  mockSelectFrom: vi.fn(),
  mockSelectRows: vi.fn(),
  mockExecute: vi.fn(),
  mockUpdateWhere: vi.fn(),
}));

vi.mock("@/lib/drizzle", () => {
  // biome-ignore lint/suspicious/noExplicitAny: test mock needs a self-referential db shape for transactions.
  const db: Record<string, any> = {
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
        chain.innerJoin = vi.fn(() => chain);
        chain.leftJoin = vi.fn(() => chain);
        chain.where = vi.fn(() => chain);
        chain.limit = vi.fn(() => Promise.resolve(mockSelectRows()));
        chain.orderBy = vi.fn(() => Promise.resolve(mockSelectRows()));
        // biome-ignore lint/suspicious/noThenProperty: mock thenable
        chain.then = (resolve: (val: unknown) => void) => Promise.resolve(mockSelectRows()).then(resolve);
        return chain;
      },
    })),
    execute: (...args: unknown[]) => mockExecute(...args),
  };

  db.transaction = (callback: (tx: typeof db) => Promise<unknown>) => callback(db);

  return { db };
});

import { invalidate } from "@/lib/cache";
import { assertValidProfileTransition } from "@/lib/contracts";
import { getActiveYear } from "@/lib/queries/active-year";

import {
  applyDiscount,
  assignFeeTier,
  exportForMonarch,
  getPaymentSummary,
  recordManualPayment,
  recordRefund,
} from "./actions";
import { buildRefundablePaymentOptions } from "./refund-ledger";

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
    mockSelectRows.mockReturnValue([]);
    mockFindFirst.mockResolvedValue({ status: "approved" });
    mockExecute.mockResolvedValue([{ get_payment_status: "paid" }]);
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("inserts a payment and returns success", async () => {
    mockFindFirst.mockResolvedValue({ status: "active" }); // not approved, no activation needed
    mockExecute.mockResolvedValue([{ get_payment_status: "unpaid" }]);

    const result = await recordManualPayment(buildFormData());

    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalledTimes(2);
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

  it("rejects when user lacks finance role", async () => {
    const { hasAdminRole } = await import("@/lib/auth/roles");
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    const result = await recordManualPayment(buildFormData());

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Finance role required");
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("creates dues_payment when paying for another user", async () => {
    mockFindFirst.mockResolvedValue({ status: "active" });
    mockExecute.mockResolvedValue([{ get_payment_status: "paid" }]);

    const fd = buildFormData({ paid_for_user_id: "recipient-2" });
    const result = await recordManualPayment(fd);

    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalledTimes(2);
  });

  it("activates member when approved + paid", async () => {
    mockFindFirst.mockResolvedValue({ status: "approved" });
    mockExecute.mockResolvedValue([{ get_payment_status: "paid" }]);

    const result = await recordManualPayment(buildFormData());

    expect(result.success).toBe(true);
    expect(mockUpdateWhere).toHaveBeenCalled();
  });

  it("does not activate member when not approved", async () => {
    mockFindFirst.mockResolvedValue({ status: "active" });
    mockExecute.mockResolvedValue([{ get_payment_status: "paid" }]);

    const result = await recordManualPayment(buildFormData());

    expect(result.success).toBe(true);
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });
});

// ── recordRefund ─────────────────────────────────────────────────────────────

function buildRefundFormData(overrides: Record<string, string> = {}) {
  const fd = new FormData();
  fd.set("member_id", overrides.member_id ?? "member-1");
  fd.set("original_payment_id", overrides.original_payment_id ?? "pay-original-1");
  fd.set("amount", overrides.amount ?? "50");
  fd.set("reason", overrides.reason ?? "Duplicate payment");
  fd.set("notes", overrides.notes ?? "");
  if ("revert_status" in overrides) {
    fd.set("revert_status", overrides.revert_status);
  }
  return fd;
}

function buildRefundLedgerRows(
  overrides: { originalAmount?: string; refundedAmount?: string; originalPaymentId?: string } = {},
) {
  const rows: Array<Record<string, unknown>> = [
    {
      paymentId: overrides.originalPaymentId ?? "pay-original-1",
      memberId: "member-1",
      description: "Manual payment",
      total: overrides.originalAmount ?? "200.00",
      paymentDate: "2026-04-01T00:00:00.000Z",
      paymentMethod: "check",
      paymentStatus: "succeeded",
      rawWebhookData: { manual: true },
      payerName: "Member One",
    },
  ];

  if (overrides.refundedAmount) {
    rows.push({
      paymentId: "refund-existing-1",
      memberId: "member-1",
      description: "Existing refund",
      total: overrides.refundedAmount,
      paymentDate: "2026-04-03T00:00:00.000Z",
      paymentMethod: "refund",
      paymentStatus: "succeeded",
      rawWebhookData: {
        manual: true,
        refund: true,
        original_payment_id: overrides.originalPaymentId ?? "pay-original-1",
        member_id: "member-1",
      },
      payerName: "Member One",
    });
  }

  return rows;
}

describe("recordRefund", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertReturning.mockResolvedValue([{ id: "refund-1" }]);
    mockInsertValues.mockReturnValue(undefined);
    mockSelectRows.mockReturnValue(buildRefundLedgerRows());
    mockFindFirst.mockResolvedValue({ id: "member-1", status: "active" });
    mockExecute.mockResolvedValue([{ get_payment_status: "paid" }]);
    mockUpdateWhere.mockResolvedValue(undefined);
    vi.mocked(getActiveYear).mockResolvedValue({ year: 2026 } as never);
  });

  it("inserts a negative-amount payment and dues_payment record", async () => {
    const result = await recordRefund(buildRefundFormData());

    expect(result.success).toBe(true);
    // insert called twice: once for payments, once for duesPayments
    expect(mockInsertValues).toHaveBeenCalledTimes(2);
    expect(invalidate.adminPayments).toHaveBeenCalled();
    expect(invalidate.adminProfiles).toHaveBeenCalled();
  });

  it("returns error when payment insert fails", async () => {
    mockInsertReturning.mockResolvedValue([]);

    const result = await recordRefund(buildRefundFormData());

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to record refund");
  });

  it("reverts active member to approved when refund causes unpaid status", async () => {
    mockFindFirst.mockResolvedValue({ id: "member-1", status: "active" });
    mockExecute.mockResolvedValue([{ get_payment_status: "unpaid" }]);

    const result = await recordRefund(buildRefundFormData());

    expect(result.success).toBe(true);
    expect(mockUpdateWhere).toHaveBeenCalled();
    expect(assertValidProfileTransition).toHaveBeenCalledWith("active", "approved");
  });

  it("does not revert member status when still paid after refund", async () => {
    mockFindFirst.mockResolvedValue({ id: "member-1", status: "active" });
    mockExecute.mockResolvedValue([{ get_payment_status: "paid" }]);

    const result = await recordRefund(buildRefundFormData());

    expect(result.success).toBe(true);
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("does not revert non-active member status", async () => {
    mockFindFirst.mockResolvedValue({ id: "member-1", status: "approved" });
    mockExecute.mockResolvedValue([{ get_payment_status: "unpaid" }]);

    const result = await recordRefund(buildRefundFormData());

    expect(result.success).toBe(true);
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("does not revert active member status when revert_status=false", async () => {
    mockFindFirst.mockResolvedValue({ id: "member-1", status: "active" });
    mockExecute.mockResolvedValue([{ get_payment_status: "unpaid" }]);

    const result = await recordRefund(buildRefundFormData({ revert_status: "false" }));

    expect(result.success).toBe(true);
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("defaults revert_status to true when field is omitted from FormData", async () => {
    mockFindFirst.mockResolvedValue({ id: "member-1", status: "active" });
    mockExecute.mockResolvedValue([{ get_payment_status: "unpaid" }]);

    // omit revert_status entirely — should behave as true
    const result = await recordRefund(buildRefundFormData());

    expect(result.success).toBe(true);
    expect(mockUpdateWhere).toHaveBeenCalled();
    expect(assertValidProfileTransition).toHaveBeenCalledWith("active", "approved");
  });

  it("rejects when member does not belong to the org", async () => {
    mockFindFirst.mockResolvedValue(null);

    const result = await recordRefund(buildRefundFormData());

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Member not found");
  });

  it("rejects when user lacks finance role", async () => {
    const { hasAdminRole } = await import("@/lib/auth/roles");
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    const result = await recordRefund(buildRefundFormData());

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Finance role required");
  });

  it("returns error for invalid amount", async () => {
    const fd = buildRefundFormData({ amount: "0" });
    const result = await recordRefund(fd);

    expect(result.success).toBe(false);
  });

  it("rejects when original payment has already been fully refunded", async () => {
    mockSelectRows.mockReturnValue(buildRefundLedgerRows({ originalAmount: "50.00", refundedAmount: "-50.00" }));

    const result = await recordRefund(buildRefundFormData({ amount: "10" }));

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("not refundable");
  });

  it("rejects when refund exceeds remaining refundable balance", async () => {
    mockSelectRows.mockReturnValue(buildRefundLedgerRows({ originalAmount: "200.00", refundedAmount: "-75.00" }));

    const result = await recordRefund(buildRefundFormData({ amount: "150" }));

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("remaining refundable balance");
  });

  it("returns error when reason is missing or whitespace-only", async () => {
    const result = await recordRefund(buildRefundFormData({ reason: "   " }));

    expect(result.success).toBe(false);
  });
});

describe("buildRefundablePaymentOptions", () => {
  it("subtracts legacy refund rows from the most recent original payments", () => {
    const options = buildRefundablePaymentOptions([
      ...buildRefundLedgerRows({
        originalPaymentId: "older-payment",
        originalAmount: "100.00",
      }),
      {
        paymentId: "newer-payment",
        memberId: "member-1",
        description: "Newer payment",
        total: "200.00",
        paymentDate: "2026-04-02T00:00:00.000Z",
        paymentMethod: "check",
        paymentStatus: "succeeded",
        rawWebhookData: { manual: true },
        payerName: "Member One",
      },
      {
        paymentId: "legacy-refund-1",
        memberId: "member-1",
        description: "Legacy refund",
        total: "-75.00",
        paymentDate: "2026-04-03T00:00:00.000Z",
        paymentMethod: "refund",
        paymentStatus: "succeeded",
        rawWebhookData: { manual: true, refund: true, reason: "Legacy refund" },
        payerName: "Member One",
      },
    ]);

    expect(options).toEqual([
      expect.objectContaining({
        paymentId: "newer-payment",
        refundedAmount: 75,
        remainingRefundable: 125,
      }),
      expect.objectContaining({
        paymentId: "older-payment",
        refundedAmount: 0,
        remainingRefundable: 100,
      }),
    ]);
  });

  it("sorts invalid payment dates predictably", () => {
    const options = buildRefundablePaymentOptions([
      {
        paymentId: "invalid-date",
        memberId: "member-1",
        description: "Invalid date",
        total: "100.00",
        paymentDate: "not-a-date",
        paymentMethod: "check",
        paymentStatus: "succeeded",
        rawWebhookData: { manual: true },
        payerName: "Member One",
      },
      {
        paymentId: "valid-date",
        memberId: "member-1",
        description: "Valid date",
        total: "100.00",
        paymentDate: "2026-04-02T00:00:00.000Z",
        paymentMethod: "check",
        paymentStatus: "succeeded",
        rawWebhookData: { manual: true },
        payerName: "Member One",
      },
    ]);

    expect(options.map((option) => option.paymentId)).toEqual(["valid-date", "invalid-date"]);
  });
});

describe("getPaymentSummary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects when user lacks finance role", async () => {
    const { hasAdminRole } = await import("@/lib/auth/roles");
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    const result = await getPaymentSummary();

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Finance role required");
  });

  it("returns aggregated payment summary", async () => {
    const { db } = await import("@/lib/drizzle");
    vi.mocked(db.select).mockReturnValueOnce({
      from: vi.fn(() => ({
        where: vi.fn().mockResolvedValue([
          { amountOwed: "250", amountPaid: "250", balance: "0", paymentStatus: "paid" },
          { amountOwed: "250", amountPaid: "0", balance: "250", paymentStatus: "unpaid" },
          { amountOwed: "250", amountPaid: "100", balance: "150", paymentStatus: "partial" },
        ]),
      })),
    } as never);

    const result = await getPaymentSummary();

    expect(result).toEqual(
      expect.objectContaining({
        success: true,
        data: {
          totalUsers: 3,
          totalOwed: 750,
          totalPaid: 350,
          totalBalance: 400,
          paidCount: 1,
          partialCount: 1,
          unpaidCount: 1,
        },
      }),
    );
  });

  it("returns null when query fails", async () => {
    const { db } = await import("@/lib/drizzle");
    vi.mocked(db.select).mockReturnValueOnce({
      from: vi.fn(() => ({
        where: vi.fn().mockResolvedValue(null),
      })),
    } as never);

    const result = await getPaymentSummary();

    expect(result).toEqual(expect.objectContaining({ success: true, data: null }));
  });

  it("returns zeros for empty data", async () => {
    const { db } = await import("@/lib/drizzle");
    vi.mocked(db.select).mockReturnValueOnce({
      from: vi.fn(() => ({
        where: vi.fn().mockResolvedValue([]),
      })),
    } as never);

    const result = await getPaymentSummary();

    expect(result).toEqual(
      expect.objectContaining({
        success: true,
        data: {
          totalUsers: 0,
          totalOwed: 0,
          totalPaid: 0,
          totalBalance: 0,
          paidCount: 0,
          partialCount: 0,
          unpaidCount: 0,
        },
      }),
    );
  });
});

describe("assignFeeTier", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertValues.mockReturnValue(undefined);
    mockInsertOnConflictDoUpdate.mockResolvedValue(undefined);
  });

  it("rejects when user lacks finance role", async () => {
    const { hasAdminRole } = await import("@/lib/auth/roles");
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    const result = await assignFeeTier("user-1", "tier-1", "admin-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Finance role required");
    expect(mockInsertValues).not.toHaveBeenCalled();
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

  it("rejects when user lacks finance role", async () => {
    const { hasAdminRole } = await import("@/lib/auth/roles");
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    const result = await applyDiscount("user-1", "discount-1", "admin-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Finance role required");
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("inserts discount and invalidates cache", async () => {
    const result = await applyDiscount("user-1", "discount-1", "admin-1");

    expect(result.success).toBe(true);
    expect(invalidate.adminPayments).toHaveBeenCalled();
  });

  it("returns friendly error for duplicate discount (23505)", async () => {
    // applyDiscount uses insert without onConflictDoUpdate, catches errors
    mockInsertValues.mockImplementationOnce(() => {
      throw Object.assign(new Error("duplicate key value violates unique constraint"), { code: "23505" });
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

describe("recordManualPayment — additional branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertReturning.mockResolvedValue([{ id: "pay-1" }]);
    mockInsertOnConflictDoUpdate.mockResolvedValue(undefined);
    mockInsertValues.mockReturnValue(undefined);
    mockFindFirst.mockResolvedValue({ status: "approved" });
    mockExecute.mockResolvedValue([{ get_payment_status: "paid" }]);
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("creates a single dues_payment when paid_for_user_id equals payerId", async () => {
    mockFindFirst.mockResolvedValue({ status: "active" });
    mockExecute.mockResolvedValue([{ get_payment_status: "unpaid" }]);

    const fd = buildFormData({ paid_for_user_id: "payer-1" }); // same as user_id
    const result = await recordManualPayment(fd);

    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalledTimes(2);
  });

  it("does not activate member when payment status is not paid", async () => {
    mockFindFirst.mockResolvedValue({ status: "approved" });
    mockExecute.mockResolvedValue([{ get_payment_status: "unpaid" }]);

    const result = await recordManualPayment(buildFormData());

    expect(result.success).toBe(true);
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("does not activate when profile is null", async () => {
    mockFindFirst.mockResolvedValue(null);
    mockExecute.mockResolvedValue([{ get_payment_status: "paid" }]);

    const result = await recordManualPayment(buildFormData());

    expect(result.success).toBe(true);
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("does not activate when payment status row is null", async () => {
    mockFindFirst.mockResolvedValue({ status: "approved" });
    mockExecute.mockResolvedValue([]);

    const result = await recordManualPayment(buildFormData());

    expect(result.success).toBe(true);
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("uses recipient (paid_for_user_id) for profile lookup when paying for another user", async () => {
    mockFindFirst.mockResolvedValue({ status: "approved" });
    mockExecute.mockResolvedValue([{ get_payment_status: "paid" }]);

    const fd = buildFormData({ paid_for_user_id: "recipient-2" });
    const result = await recordManualPayment(fd);

    expect(result.success).toBe(true);
    // Profile lookup should be for recipient-2, not payer-1
    expect(mockFindFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.anything() }));
    expect(mockUpdateWhere).toHaveBeenCalled();
  });
});

describe("applyDiscount — additional branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertValues.mockReturnValue(undefined);
    mockInsertOnConflictDoUpdate.mockResolvedValue(undefined);
  });

  it("returns friendly error for duplicate discount (duplicate keyword)", async () => {
    mockInsertValues.mockImplementationOnce(() => {
      throw new Error("duplicate key value violates unique constraint");
    });

    const result = await applyDiscount("user-1", "discount-1", "admin-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("This discount has already been applied");
  });

  it("returns friendly error for SQLSTATE 23505 in message (no .code property)", async () => {
    mockInsertValues.mockImplementationOnce(() => {
      throw new Error("23505 unique constraint violation");
    });

    const result = await applyDiscount("user-1", "discount-1", "admin-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("This discount has already been applied");
  });

  it("handles non-Error thrown values", async () => {
    mockInsertValues.mockImplementationOnce(() => {
      throw "string error";
    });

    const result = await applyDiscount("user-1", "discount-1", "admin-1");

    expect(result.success).toBe(false);
    // Non-Error objects fall through to re-throw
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

    const result = await exportForMonarch();

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toContain("Date,Merchant,Category,Amount");
      expect(result.data).toContain("Alice Smith");
      expect(result.data).toContain("250.00");
    }
  });

  it("returns error when user lacks finance role", async () => {
    const { hasAdminRole } = await import("@/lib/auth/roles");
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

    const result = await exportForMonarch();

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Finance role required");
  });

  it("falls back to email when profileName is null", async () => {
    const { db } = await import("@/lib/drizzle");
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
                  amount: "100.00",
                  paymentDate: "2024-06-01T00:00:00Z",
                  paymentMethod: "stripe",
                  profileName: null,
                  profileEmail: "bob@example.com",
                },
              ]),
            })),
          })),
        })),
      } as never)
      .mockReturnValueOnce({
        from: vi.fn(() => ({
          leftJoin: vi.fn(() => ({
            where: vi.fn().mockResolvedValue([]),
          })),
        })),
      } as never);

    const result = await exportForMonarch();
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toContain("bob@example.com");
    }
  });

  it("uses 'Unknown Member' when both profileName and profileEmail are null", async () => {
    const { db } = await import("@/lib/drizzle");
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
                  amount: "50.00",
                  paymentDate: "2024-07-01T00:00:00Z",
                  paymentMethod: "cash",
                  profileName: null,
                  profileEmail: null,
                },
              ]),
            })),
          })),
        })),
      } as never)
      .mockReturnValueOnce({
        from: vi.fn(() => ({
          leftJoin: vi.fn(() => ({
            where: vi.fn().mockResolvedValue([]),
          })),
        })),
      } as never);

    const result = await exportForMonarch();
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toContain("Unknown Member");
    }
  });

  it("defaults to 'Camp Dues' when user has no fee assignment", async () => {
    const { db } = await import("@/lib/drizzle");
    const mockSelect = vi.mocked(db.select);
    mockSelect
      .mockReturnValueOnce({
        from: vi.fn(() => ({
          leftJoin: vi.fn(() => ({
            where: vi.fn(() => ({
              orderBy: vi.fn().mockResolvedValue([
                {
                  id: "pay-1",
                  userId: "user-no-fee",
                  amount: "200.00",
                  paymentDate: "2024-05-01T00:00:00Z",
                  paymentMethod: "check",
                  profileName: "Charlie",
                  profileEmail: "charlie@example.com",
                },
              ]),
            })),
          })),
        })),
      } as never)
      .mockReturnValueOnce({
        from: vi.fn(() => ({
          leftJoin: vi.fn(() => ({
            where: vi.fn().mockResolvedValue([]), // no fee assignments
          })),
        })),
      } as never);

    const result = await exportForMonarch();
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toContain("Camp Dues");
    }
  });

  it("handles null paymentDate gracefully", async () => {
    const { db } = await import("@/lib/drizzle");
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
                  amount: "75.00",
                  paymentDate: null,
                  paymentMethod: "stripe",
                  profileName: "Alice",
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
            where: vi.fn().mockResolvedValue([]),
          })),
        })),
      } as never);

    const result = await exportForMonarch();
    expect(result.success).toBe(true);
    if (result.success) {
      // Empty date field
      expect(result.data).toContain(",Alice,Camp Dues,75.00");
    }
  });

  it("escapes CSV fields containing commas and quotes", async () => {
    const { db } = await import("@/lib/drizzle");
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
                  amount: "300.00",
                  paymentDate: "2024-08-15T00:00:00Z",
                  paymentMethod: "stripe",
                  profileName: 'O"Brien, Alice',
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
            where: vi.fn().mockResolvedValue([]),
          })),
        })),
      } as never);

    const result = await exportForMonarch();
    expect(result.success).toBe(true);
    if (result.success) {
      // Name with commas and quotes should be escaped
      expect(result.data).toContain('"O""Brien, Alice"');
    }
  });

  it("handles null amount gracefully (defaults to 0.00)", async () => {
    const { db } = await import("@/lib/drizzle");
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
                  amount: null,
                  paymentDate: "2024-08-15T00:00:00Z",
                  paymentMethod: "stripe",
                  profileName: "Alice",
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
            where: vi.fn().mockResolvedValue([]),
          })),
        })),
      } as never);

    const result = await exportForMonarch();
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toContain("0.00");
    }
  });

  it("accepts custom date range options", async () => {
    const { db } = await import("@/lib/drizzle");
    const mockSelect = vi.mocked(db.select);
    mockSelect
      .mockReturnValueOnce({
        from: vi.fn(() => ({
          leftJoin: vi.fn(() => ({
            where: vi.fn(() => ({
              orderBy: vi.fn().mockResolvedValue([]),
            })),
          })),
        })),
      } as never)
      .mockReturnValueOnce({
        from: vi.fn(() => ({
          leftJoin: vi.fn(() => ({
            where: vi.fn().mockResolvedValue([]),
          })),
        })),
      } as never);

    const result = await exportForMonarch({ startDate: "2024-01-01", endDate: "2024-12-31" });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toBe("Date,Merchant,Category,Amount");
    }
  });
});
