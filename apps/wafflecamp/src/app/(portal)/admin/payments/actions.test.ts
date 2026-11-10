import { PostgrestError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

// ── Hoisted variables (available inside vi.mock factories) ──────────────────

const {
  mockInvalidate,
  mockHasAdminRole,
  mockSelectResults,
  mockInsertResults,
  mockUpsertResults,
  mockRpcResults,
  tableChains,
  mockFrom,
  mockRpc,
} = vi.hoisted(() => {
  const mockInvalidate = {
    adminPayments: vi.fn(),
    adminProfiles: vi.fn(),
  };
  const mockHasAdminRole = vi.fn((..._args: unknown[]) => Promise.resolve(true));
  const mockSelectResults: Record<string, { data: unknown; error: unknown }> = {};
  const mockInsertResults: Record<string, { data: unknown; error: unknown }> = {};
  const mockUpsertResults: Record<string, { data: unknown; error: unknown }> = {};
  const mockRpcResults: Record<string, { data: unknown; error: unknown }> = {};

  function makeChain(table: string) {
    const chain: Record<string, unknown> = {};
    chain.select = vi.fn(() => chain);
    chain.insert = vi.fn(() => {
      const result = mockInsertResults[table] ?? {
        data: null,
        error: null,
      };
      return {
        select: vi.fn(() => ({
          single: vi.fn(() => Promise.resolve(result)),
        })),
        // biome-ignore lint/suspicious/noThenProperty: mock thenable for Supabase await
        then: (resolve: (v: unknown) => void) => resolve(result),
      };
    });
    chain.upsert = vi.fn(() => {
      const result = mockUpsertResults[table] ?? {
        data: null,
        error: null,
      };
      return {
        // biome-ignore lint/suspicious/noThenProperty: mock thenable for Supabase await
        then: (resolve: (v: unknown) => void) => resolve(result),
      };
    });
    chain.update = vi.fn(() => chain);
    chain.eq = vi.fn(() => chain);
    chain.is = vi.fn(() => chain);
    chain.gte = vi.fn(() => chain);
    chain.lte = vi.fn(() => chain);
    chain.in = vi.fn(() => chain);
    chain.order = vi.fn(() => chain);
    chain.single = vi.fn(() => {
      const result = mockSelectResults[table] ?? {
        data: null,
        error: null,
      };
      return Promise.resolve(result);
    });
    // biome-ignore lint/suspicious/noThenProperty: mock thenable for Supabase await
    chain.then = (resolve: (v: unknown) => void) => {
      const result = mockSelectResults[table] ?? {
        data: null,
        error: null,
      };
      return resolve(result);
    };
    return chain;
  }

  const tableChains: Record<string, ReturnType<typeof makeChain>> = {};

  function getTableChain(table: string) {
    if (!tableChains[table]) {
      tableChains[table] = makeChain(table);
    }
    return tableChains[table];
  }

  const mockFrom = vi.fn((table: string) => getTableChain(table));
  const mockRpc = vi.fn((fn: string) => {
    const result = mockRpcResults[fn] ?? { data: null, error: null };
    return Promise.resolve(result);
  });

  return {
    mockInvalidate,
    mockHasAdminRole,
    mockSelectResults,
    mockInsertResults,
    mockUpsertResults,
    mockRpcResults,
    tableChains,
    mockFrom,
    mockRpc,
  };
});

// ── Mocks (must be before imports) ──────────────────────────────────────────

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  unstable_cache: vi.fn((fn: (...args: never) => unknown) => fn),
}));

vi.mock("@/lib/cache", () => ({ invalidate: mockInvalidate }));

vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));

vi.mock("@/lib/auth/roles", () => ({
  hasAdminRole: (...args: unknown[]) => mockHasAdminRole(...args),
}));

vi.mock("@/lib/contracts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/contracts")>();
  return {
    ...actual,
    assertApplicationProfileSync: vi.fn(),
    assertValidProfileTransition: vi.fn(),
  };
});

vi.mock("@/lib/errors/helpers", () => ({
  requireAuth: vi.fn().mockResolvedValue({ id: "admin-1" }),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(() => ({
    from: mockFrom,
    rpc: mockRpc,
  })),
}));

vi.mock("@/lib/payments/activate-if-paid", () => ({
  activateIfPaid: vi.fn().mockResolvedValue(false),
}));

vi.mock("@/lib/analytics", () => ({
  EVENTS: {
    MANUAL_PAYMENT_RECORDED: "manual_payment_recorded",
    FEE_TIER_ASSIGNED: "fee_tier_assigned",
    DISCOUNT_APPLIED: "discount_applied",
  },
  identifyFromDb: vi.fn(),
  track: vi.fn(),
}));

vi.mock("@/lib/notifications/logistics", () => ({
  notifyAdminsOfMemberChange: vi.fn(),
}));

vi.mock("@/lib/queries", () => ({
  getProfileById: vi.fn().mockResolvedValue({
    data: { id: "u1", name: "Payer Name", email: "payer@example.com", status: "active" },
    error: null,
  }),
}));

vi.mock("@/lib/webhooks/givebutter", () => ({
  applyRefundToPayment: vi.fn().mockResolvedValue({ skipped: false }),
}));

// verify-refund itself stays real — only the HTTP client is faked, so these
// tests exercise the actual Givebutter verification logic.
const { mockGetTransaction } = vi.hoisted(() => ({ mockGetTransaction: vi.fn() }));
vi.mock("@/lib/givebutter/client", () => ({
  GivebutterClient: class {
    getTransaction = mockGetTransaction;
  },
}));

/** A Givebutter transaction whose line carries `refunded`. */
const givebutterTransaction = (refunded: boolean, refundedAt: string | null = null) => ({
  id: "tx-1",
  status: "succeeded",
  amount: 100,
  transactions: [{ id: "line-1", amount: 100, refunded, refunded_at: refundedAt, line_items: [] }],
});

// ── Helpers ─────────────────────────────────────────────────────────────────

function getTableChain(table: string) {
  return tableChains[table];
}

function clearState() {
  vi.clearAllMocks();
  for (const key of Object.keys(tableChains)) {
    delete tableChains[key];
  }
  for (const key of Object.keys(mockSelectResults)) {
    delete mockSelectResults[key];
  }
  for (const key of Object.keys(mockInsertResults)) {
    delete mockInsertResults[key];
  }
  for (const key of Object.keys(mockUpsertResults)) {
    delete mockUpsertResults[key];
  }
  for (const key of Object.keys(mockRpcResults)) {
    delete mockRpcResults[key];
  }
  // Default: Givebutter confirms the refund, so tests that aren't about
  // verification behave as before.
  mockGetTransaction.mockResolvedValue(givebutterTransaction(true, "2026-04-23T10:00:00Z"));
}

// ── Import actions under test ───────────────────────────────────────────────

import { getProfileById } from "@/lib/queries";

import {
  assignFeeTier,
  exportForMonarch,
  getMemberPayments,
  getPaymentSummary,
  getUnmatchedRefunds,
  linkRefundToPayment,
  recordManualPayment,
  refundPayment,
} from "./actions";

// ── Tests ───────────────────────────────────────────────────────────────────

describe("recordManualPayment", () => {
  beforeEach(clearState);

  function buildFormData(overrides: Record<string, string> = {}) {
    const fd = new FormData();
    fd.set("user_id", overrides.user_id ?? "payer-1");
    fd.set("paid_for_user_id", overrides.paid_for_user_id ?? "");
    fd.set("amount", overrides.amount ?? "250");
    fd.set("method", overrides.method ?? "check");
    fd.set("notes", overrides.notes ?? "Manual payment");
    return fd;
  }

  it("rejects when user lacks finance role", async () => {
    mockHasAdminRole.mockResolvedValueOnce(false);

    const result = await recordManualPayment(buildFormData());

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Finance role required");
    expect(mockHasAdminRole).toHaveBeenCalledWith("finance");
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("inserts a payment and returns success", async () => {
    mockInsertResults.payments = { data: { id: "pay-1" }, error: null };

    const result = await recordManualPayment(buildFormData());

    expect(result.success).toBe(true);
    expect(mockFrom).toHaveBeenCalledWith("payments");
    expect(mockFrom).toHaveBeenCalledWith("dues_payments");
    expect(getTableChain("dues_payments").insert).toHaveBeenCalledWith(
      expect.objectContaining({
        payment_id: "pay-1",
        user_id: "payer-1",
        paid_by_user_id: null,
        total: 250,
        dues_type: "base_dues",
      }),
    );
    expect(mockInvalidate.adminPayments).toHaveBeenCalled();
    expect(mockInvalidate.adminProfiles).toHaveBeenCalled();
  });

  it("returns error when payment insert fails", async () => {
    mockInsertResults.payments = {
      data: null,
      error: { message: "Insert failed" },
    };

    const result = await recordManualPayment(buildFormData());

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Insert failed");
    expect(mockInvalidate.adminPayments).not.toHaveBeenCalled();
  });

  it("creates dues_payment when paying for another user", async () => {
    mockInsertResults.payments = { data: { id: "pay-2" }, error: null };
    mockInsertResults.dues_payments = { data: null, error: null };

    const fd = buildFormData({
      user_id: "payer-1",
      paid_for_user_id: "recipient-2",
    });
    await recordManualPayment(fd);

    expect(mockFrom).toHaveBeenCalledWith("dues_payments");
    expect(getTableChain("dues_payments").insert).toHaveBeenCalledWith(
      expect.objectContaining({
        payment_id: "pay-2",
        user_id: "recipient-2",
        paid_by_user_id: "payer-1",
      }),
    );
  });

  it("delegates activation to activateIfPaid", async () => {
    const { activateIfPaid } = await import("@/lib/payments/activate-if-paid");
    mockInsertResults.payments = { data: { id: "pay-3" }, error: null };

    await recordManualPayment(buildFormData());

    expect(activateIfPaid).toHaveBeenCalled();
  });
});

describe("getPaymentSummary", () => {
  beforeEach(clearState);

  it("returns aggregated payment summary", async () => {
    mockSelectResults.user_payment_status = {
      data: [
        {
          amount_owed: 500,
          amount_paid: 500,
          balance: 0,
          payment_status: "paid",
        },
        {
          amount_owed: 500,
          amount_paid: 200,
          balance: 300,
          payment_status: "partial",
        },
        {
          amount_owed: 500,
          amount_paid: 0,
          balance: 500,
          payment_status: "unpaid",
        },
      ],
      error: null,
    };

    const result = await getPaymentSummary();

    expect(result).toEqual({
      totalUsers: 3,
      totalOwed: 1500,
      totalPaid: 700,
      totalBalance: 800,
      paidCount: 1,
      partialCount: 1,
      unpaidCount: 1,
    });
  });

  it("returns null when query fails", async () => {
    mockSelectResults.user_payment_status = {
      data: null,
      error: { message: "DB error" },
    };

    const result = await getPaymentSummary();

    expect(result).toBeNull();
  });

  it("returns zeros for empty data", async () => {
    mockSelectResults.user_payment_status = { data: [], error: null };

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
  beforeEach(clearState);

  it("upserts fee assignment and invalidates cache", async () => {
    mockUpsertResults.fee_assignments = { data: null, error: null };

    const result = await assignFeeTier("user-1", "tier-1");

    expect(result.success).toBe(true);
    expect(mockFrom).toHaveBeenCalledWith("fee_assignments");
    expect(mockInvalidate.adminPayments).toHaveBeenCalled();
  });

  it("returns error when upsert fails", async () => {
    mockUpsertResults.fee_assignments = {
      data: null,
      error: { message: "Upsert failed" },
    };

    const result = await assignFeeTier("user-1", "tier-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Upsert failed");
    expect(mockInvalidate.adminPayments).not.toHaveBeenCalled();
  });

  it("passes fee_type through to upsert", async () => {
    mockUpsertResults.fee_assignments = { data: null, error: null };

    await assignFeeTier("user-1", "tier-1", "addon");

    const chain = getTableChain("fee_assignments");
    expect(chain.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ fee_type: "addon" }),
      expect.objectContaining({ onConflict: "user_id,fee_type,year" }),
    );
  });
});

describe("exportForMonarch", () => {
  beforeEach(clearState);

  it("throws when user lacks finance role", async () => {
    mockHasAdminRole.mockResolvedValueOnce(false);

    await expect(exportForMonarch()).rejects.toThrow("Finance role required");
  });

  it("returns CSV with header and payment rows", async () => {
    mockHasAdminRole.mockResolvedValueOnce(true);
    mockSelectResults.payments = {
      data: [
        {
          id: "p1",
          user_id: "u1",
          amount: 500,
          payment_date: "2025-03-15T00:00:00Z",
          payment_method: "card",
          profile: { name: "Alice Smith", email: "alice@test.com" },
        },
      ],
      error: null,
    };
    mockSelectResults.fee_assignments = {
      data: [
        {
          user_id: "u1",
          fee_tier: { name: "Standard" },
        },
      ],
      error: null,
    };

    const csv = await exportForMonarch();

    expect(csv).toContain("Date,Merchant,Category,Amount");
    expect(csv).toContain("2025-03-15,Alice Smith,Standard,500.00");
  });

  it("throws when payments query fails", async () => {
    mockHasAdminRole.mockResolvedValueOnce(true);
    mockSelectResults.payments = {
      data: null,
      error: { message: "DB error" },
    };

    await expect(exportForMonarch()).rejects.toThrow("Failed to fetch payments");
  });

  it("escapes CSV fields with commas", async () => {
    mockHasAdminRole.mockResolvedValueOnce(true);
    mockSelectResults.payments = {
      data: [
        {
          id: "p2",
          user_id: "u2",
          amount: 100,
          payment_date: "2025-06-01T00:00:00Z",
          payment_method: "check",
          profile: {
            name: "Smith, John",
            email: "john@test.com",
          },
        },
      ],
      error: null,
    };
    mockSelectResults.fee_assignments = { data: [], error: null };

    const csv = await exportForMonarch();

    expect(csv).toContain('"Smith, John"');
  });

  it("uses Unknown Member when profile is null", async () => {
    mockHasAdminRole.mockResolvedValueOnce(true);
    mockSelectResults.payments = {
      data: [
        {
          id: "p3",
          user_id: "u3",
          amount: 50,
          payment_date: "2025-01-01T00:00:00Z",
          payment_method: "cash",
          profile: null,
        },
      ],
      error: null,
    };
    mockSelectResults.fee_assignments = { data: [], error: null };

    const csv = await exportForMonarch();

    expect(csv).toContain("Unknown Member");
  });
});

describe("refundPayment", () => {
  beforeEach(clearState);

  it("rejects when user lacks finance role", async () => {
    mockHasAdminRole.mockResolvedValueOnce(false);
    const result = await refundPayment("pay-1");
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Finance role required");
  });

  it("returns not found when payment does not exist", async () => {
    mockHasAdminRole.mockResolvedValueOnce(true);
    const { createServiceClient } = await import("@/lib/supabase/server");
    vi.mocked(createServiceClient).mockReturnValueOnce({
      from: vi.fn((table: string) => {
        if (table === "payments") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({ data: null, error: { message: "not found" } }),
              })),
            })),
          };
        }
        return {};
      }),
      rpc: vi.fn(),
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any);

    const result = await refundPayment("missing");
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Payment not found");
  });

  it("returns conflict when payment already refunded", async () => {
    mockHasAdminRole.mockResolvedValueOnce(true);
    const { createServiceClient } = await import("@/lib/supabase/server");
    vi.mocked(createServiceClient).mockReturnValueOnce({
      from: vi.fn((table: string) => {
        if (table === "payments") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({
                  data: { id: "pay-1", payment_status: "refunded", user_id: "u1", amount: 100 },
                  error: null,
                }),
              })),
            })),
          };
        }
        return {};
      }),
      rpc: vi.fn(),
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any);

    const result = await refundPayment("pay-1");
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("already refunded");
  });

  it("delegates to applyRefundToPayment and invalidates caches on success", async () => {
    mockHasAdminRole.mockResolvedValueOnce(true);

    const { createServiceClient } = await import("@/lib/supabase/server");
    vi.mocked(createServiceClient).mockReturnValueOnce({
      from: vi.fn((table: string) => {
        if (table === "payments") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({
                  data: {
                    id: "pay-1",
                    payment_status: "succeeded",
                    user_id: "u1",
                    amount: 100,
                    givebutter_transaction_id: "tx-1",
                  },
                  error: null,
                }),
              })),
            })),
          };
        }
        return {};
      }),
      rpc: vi.fn(),
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any);

    const { applyRefundToPayment } = await import("@/lib/webhooks/givebutter");
    const result = await refundPayment("pay-1");

    expect(result.success).toBe(true);
    expect(applyRefundToPayment).toHaveBeenCalledWith(
      expect.anything(),
      "pay-1",
      expect.objectContaining({ id: "u1", name: "Payer Name" }),
      expect.any(String),
      "tx-1",
      100,
    );
    expect(mockInvalidate.adminPayments).toHaveBeenCalled();
    expect(mockInvalidate.adminProfiles).toHaveBeenCalled();
  });

  // WAFW-435: a local-only refund reads as unpaid dues and triggers nudge emails
  // for money the member never got back.
  const mockSucceededPayment = async (givebutterTransactionId: string | null) => {
    const { createServiceClient } = await import("@/lib/supabase/server");
    vi.mocked(createServiceClient).mockReturnValueOnce({
      from: vi.fn((table: string) => {
        if (table === "payments") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({
                  data: {
                    id: "pay-1",
                    payment_status: "succeeded",
                    user_id: "u1",
                    amount: 1500,
                    givebutter_transaction_id: givebutterTransactionId,
                  },
                  error: null,
                }),
              })),
            })),
          };
        }
        return {};
      }),
      rpc: vi.fn(),
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any);
  };

  it("refuses to mirror a refund Givebutter does not have", async () => {
    mockHasAdminRole.mockResolvedValueOnce(true);
    mockGetTransaction.mockResolvedValue(givebutterTransaction(false));
    await mockSucceededPayment("tx-1");

    const { applyRefundToPayment } = await import("@/lib/webhooks/givebutter");
    const result = await refundPayment("pay-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("not refunded");
    expect(applyRefundToPayment).not.toHaveBeenCalled();
    expect(mockInvalidate.adminPayments).not.toHaveBeenCalled();
  });

  it("records Givebutter's refunded_at rather than the button-press time", async () => {
    mockHasAdminRole.mockResolvedValueOnce(true);
    mockGetTransaction.mockResolvedValue(givebutterTransaction(true, "2026-04-23T10:00:00Z"));
    await mockSucceededPayment("tx-1");

    const { applyRefundToPayment } = await import("@/lib/webhooks/givebutter");
    const result = await refundPayment("pay-1");

    expect(result.success).toBe(true);
    expect(applyRefundToPayment).toHaveBeenCalledWith(
      expect.anything(),
      "pay-1",
      expect.anything(),
      "2026-04-23T10:00:00Z",
      "tx-1",
      1500,
    );
  });

  it("does not refund when Givebutter cannot be reached", async () => {
    mockHasAdminRole.mockResolvedValueOnce(true);
    mockGetTransaction.mockRejectedValue(new Error("Givebutter unavailable"));
    await mockSucceededPayment("tx-1");

    const { applyRefundToPayment } = await import("@/lib/webhooks/givebutter");
    const result = await refundPayment("pay-1");

    expect(result.success).toBe(false);
    expect(applyRefundToPayment).not.toHaveBeenCalled();
  });

  it("allows a manually recorded payment with no Givebutter transaction to be refunded", async () => {
    mockHasAdminRole.mockResolvedValueOnce(true);
    await mockSucceededPayment(null);

    const { applyRefundToPayment } = await import("@/lib/webhooks/givebutter");
    const result = await refundPayment("pay-1");

    expect(result.success).toBe(true);
    expect(mockGetTransaction).not.toHaveBeenCalled();
    expect(applyRefundToPayment).toHaveBeenCalled();
  });
});

describe("getUnmatchedRefunds", () => {
  beforeEach(clearState);

  it("throws when user lacks finance role", async () => {
    mockHasAdminRole.mockResolvedValueOnce(false);
    await expect(getUnmatchedRefunds()).rejects.toThrow("Finance role required to view unmatched refunds");
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("returns unmatched refunds with amount coerced to number", async () => {
    mockSelectResults.refund_events = {
      data: [
        {
          id: "ref-1",
          amount: "50.00",
          method: "card",
          reason: "duplicate",
          refunded_at: "2025-03-01T00:00:00Z",
          givebutter_refund_id: 42,
        },
      ],
      error: null,
    };

    const result = await getUnmatchedRefunds();

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("ref-1");
    expect(result[0].amount).toBe(50);
  });

  it("returns empty array on query error", async () => {
    mockSelectResults.refund_events = { data: null, error: { message: "permission denied" } };
    const result = await getUnmatchedRefunds();
    expect(result).toEqual([]);
  });
});

describe("getMemberPayments", () => {
  beforeEach(clearState);

  it("throws when user lacks finance role", async () => {
    mockHasAdminRole.mockResolvedValueOnce(false);
    await expect(getMemberPayments("u1")).rejects.toThrow("Finance role required to view member payments");
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("returns member payments with amount coerced to number", async () => {
    mockSelectResults.payments = {
      data: [
        {
          id: "pay-1",
          amount: "350.00",
          payment_status: "succeeded",
          payment_date: "2025-03-01T00:00:00Z",
          payment_method: "card",
        },
      ],
      error: null,
    };

    const result = await getMemberPayments("u1");

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("pay-1");
    expect(result[0].amount).toBe(350);
  });

  it("throws on query error so the caller can surface it to the admin", async () => {
    mockSelectResults.payments = { data: null, error: { message: "DB error" } };
    await expect(getMemberPayments("u1")).rejects.toThrow("Failed to load member payments");
  });
});

describe("linkRefundToPayment", () => {
  beforeEach(clearState);

  it("rejects when user lacks finance role", async () => {
    mockHasAdminRole.mockResolvedValueOnce(false);
    const result = await linkRefundToPayment("ref-1", "pay-1");
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Finance role required");
  });

  it("returns not found when refund event has PGRST116 error", async () => {
    mockSelectResults.refund_events = { data: null, error: { code: "PGRST116", message: "not found" } };
    const result = await linkRefundToPayment("ref-1", "pay-1");
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Refund event not found");
  });

  it("returns conflict when refund event is already linked", async () => {
    mockSelectResults.refund_events = {
      data: { id: "ref-1", amount: "100.00", refunded_at: "2025-01-01T00:00:00Z", payment_id: "existing-pay" },
      error: null,
    };
    const result = await linkRefundToPayment("ref-1", "pay-1");
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Refund already linked");
  });

  it("rejects payments that are not in succeeded status", async () => {
    mockSelectResults.refund_events = {
      data: { id: "ref-1", amount: "100.00", refunded_at: "2025-01-01T00:00:00Z", payment_id: null },
      error: null,
    };
    mockSelectResults.payments = {
      data: { id: "pay-1", payment_status: "pending", user_id: "u1", givebutter_transaction_id: null },
      error: null,
    };

    const result = await linkRefundToPayment("ref-1", "pay-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Only succeeded payments");
  });

  it("calls applyRefundToPayment and invalidates caches on success", async () => {
    mockSelectResults.refund_events = {
      data: { id: "ref-1", amount: "100.00", refunded_at: "2025-01-01T00:00:00Z", payment_id: null },
      error: null,
    };
    mockSelectResults.payments = {
      data: { id: "pay-1", payment_status: "succeeded", user_id: "u1", givebutter_transaction_id: "tx-99" },
      error: null,
    };

    const { applyRefundToPayment } = await import("@/lib/webhooks/givebutter");
    const result = await linkRefundToPayment("ref-1", "pay-1");

    expect(result.success).toBe(true);
    expect(applyRefundToPayment).toHaveBeenCalledWith(
      expect.anything(),
      "pay-1",
      expect.objectContaining({ id: "u1" }),
      expect.any(String),
      "tx-99",
      100,
    );
    expect(mockInvalidate.adminPayments).toHaveBeenCalled();
    expect(mockInvalidate.adminProfiles).toHaveBeenCalled();
  });

  it("rolls back claim without partially reverting payment status when applyRefundToPayment throws", async () => {
    mockSelectResults.refund_events = {
      data: { id: "ref-1", amount: "75.00", refunded_at: "2025-01-01T00:00:00Z", payment_id: null },
      error: null,
    };
    mockSelectResults.payments = {
      data: { id: "pay-1", payment_status: "succeeded", user_id: "u1", givebutter_transaction_id: null },
      error: null,
    };

    const { applyRefundToPayment } = await import("@/lib/webhooks/givebutter");
    vi.mocked(applyRefundToPayment).mockRejectedValueOnce(new Error("side-effect failed"));

    const result = await linkRefundToPayment("ref-1", "pay-1");

    expect(result.success).toBe(false);
    // Rollback: claim released
    expect(getTableChain("refund_events").update).toHaveBeenCalledWith(
      expect.objectContaining({ payment_id: null, linked_by: null, linked_at: null }),
    );
    expect(getTableChain("payments").update).not.toHaveBeenCalled();
    expect(mockInvalidate.adminPayments).not.toHaveBeenCalled();
  });

  it("returns not found when payment row is missing (PGRST116)", async () => {
    mockSelectResults.refund_events = {
      data: { id: "ref-1", amount: "100.00", refunded_at: "2025-01-01T00:00:00Z", payment_id: null },
      error: null,
    };
    mockSelectResults.payments = { data: null, error: { code: "PGRST116", message: "not found" } };

    const result = await linkRefundToPayment("ref-1", "pay-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Payment not found");
  });

  it("returns validation when payment has no associated member", async () => {
    mockSelectResults.refund_events = {
      data: { id: "ref-1", amount: "100.00", refunded_at: "2025-01-01T00:00:00Z", payment_id: null },
      error: null,
    };
    mockSelectResults.payments = {
      data: { id: "pay-1", payment_status: "succeeded", user_id: null, givebutter_transaction_id: null },
      error: null,
    };

    const result = await linkRefundToPayment("ref-1", "pay-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("no associated member");
  });

  it("returns not found when payer profile is missing", async () => {
    mockSelectResults.refund_events = {
      data: { id: "ref-1", amount: "100.00", refunded_at: "2025-01-01T00:00:00Z", payment_id: null },
      error: null,
    };
    mockSelectResults.payments = {
      data: { id: "pay-1", payment_status: "succeeded", user_id: "u1", givebutter_transaction_id: null },
      error: null,
    };

    vi.mocked(getProfileById).mockResolvedValueOnce({
      success: false,
      data: null,
      count: null,
      status: 406,
      statusText: "Not Acceptable",
      error: new PostgrestError({ message: "No rows found", details: "", hint: "", code: "PGRST116" }),
    });

    const result = await linkRefundToPayment("ref-1", "pay-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Member not found");
  });

  it("returns conflict when the claim update matches no rows (concurrent link)", async () => {
    mockSelectResults.refund_events = {
      data: { id: "ref-1", amount: "100.00", refunded_at: "2025-01-01T00:00:00Z", payment_id: null },
      error: null,
    };
    mockSelectResults.payments = {
      data: { id: "pay-1", payment_status: "succeeded", user_id: "u1", givebutter_transaction_id: null },
      error: null,
    };

    mockFrom("refund_events");
    const reChain = getTableChain("refund_events");
    if (!reChain) throw new Error("expected refund_events mock chain");
    let refundSingleCalls = 0;
    reChain.single = vi.fn(() => {
      refundSingleCalls++;
      if (refundSingleCalls === 1) {
        return Promise.resolve({
          data: mockSelectResults.refund_events.data,
          error: mockSelectResults.refund_events.error,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    const { applyRefundToPayment } = await import("@/lib/webhooks/givebutter");

    const result = await linkRefundToPayment("ref-1", "pay-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Refund already linked by another admin");
    expect(vi.mocked(applyRefundToPayment)).not.toHaveBeenCalled();
    expect(mockInvalidate.adminPayments).not.toHaveBeenCalled();
  });
});
