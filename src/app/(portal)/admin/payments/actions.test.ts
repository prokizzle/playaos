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
  const mockHasAdminRole = vi.fn(() => Promise.resolve(true));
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

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@/lib/cache", () => ({ invalidate: mockInvalidate }));

vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));

vi.mock("@/lib/auth/roles", () => ({
  hasAdminRole: (...args: unknown[]) => mockHasAdminRole(...args),
}));

vi.mock("@/lib/contracts", () => ({
  assertApplicationProfileSync: vi.fn(),
  assertValidProfileTransition: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(() => ({
    from: mockFrom,
    rpc: mockRpc,
  })),
}));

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
}

// ── Import actions under test ───────────────────────────────────────────────

import { applyDiscount, assignFeeTier, exportForMonarch, getPaymentSummary, recordManualPayment } from "./actions";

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

  it("inserts a payment and returns success", async () => {
    mockInsertResults.payments = { data: { id: "pay-1" }, error: null };
    mockSelectResults.profiles = {
      data: { status: "active" },
      error: null,
    };
    mockRpcResults.get_payment_status = { data: "unpaid", error: null };

    const result = await recordManualPayment(buildFormData());

    expect(result).toEqual({ success: true });
    expect(mockFrom).toHaveBeenCalledWith("payments");
    expect(mockInvalidate.adminPayments).toHaveBeenCalled();
    expect(mockInvalidate.adminProfiles).toHaveBeenCalled();
  });

  it("returns error when payment insert fails", async () => {
    mockInsertResults.payments = {
      data: null,
      error: { message: "Insert failed" },
    };

    const result = await recordManualPayment(buildFormData());

    expect(result).toEqual({ error: "Insert failed" });
    expect(mockInvalidate.adminPayments).not.toHaveBeenCalled();
  });

  it("creates dues_payment when paying for another user", async () => {
    mockInsertResults.payments = { data: { id: "pay-2" }, error: null };
    mockInsertResults.dues_payments = { data: null, error: null };
    mockSelectResults.profiles = {
      data: { status: "active" },
      error: null,
    };
    mockRpcResults.get_payment_status = { data: "partial", error: null };

    const fd = buildFormData({
      user_id: "payer-1",
      paid_for_user_id: "recipient-2",
    });
    await recordManualPayment(fd);

    expect(mockFrom).toHaveBeenCalledWith("dues_payments");
  });

  it("activates member when approved + paid", async () => {
    mockInsertResults.payments = { data: { id: "pay-3" }, error: null };
    mockSelectResults.profiles = {
      data: { status: "approved" },
      error: null,
    };
    mockRpcResults.get_payment_status = { data: "paid", error: null };

    await recordManualPayment(buildFormData());

    const profileChain = getTableChain("profiles");
    expect(profileChain.update).toHaveBeenCalledWith(expect.objectContaining({ status: "active", role: "member" }));
  });

  it("does not activate member when not approved", async () => {
    mockInsertResults.payments = { data: { id: "pay-4" }, error: null };
    mockSelectResults.profiles = {
      data: { status: "active" },
      error: null,
    };
    mockRpcResults.get_payment_status = { data: "paid", error: null };

    await recordManualPayment(buildFormData());

    const profileChain = getTableChain("profiles");
    expect(profileChain.update).not.toHaveBeenCalled();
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

    const result = await assignFeeTier("user-1", "tier-1", "admin-1");

    expect(result).toEqual({ success: true });
    expect(mockFrom).toHaveBeenCalledWith("fee_assignments");
    expect(mockInvalidate.adminPayments).toHaveBeenCalled();
  });

  it("returns error when upsert fails", async () => {
    mockUpsertResults.fee_assignments = {
      data: null,
      error: { message: "Upsert failed" },
    };

    const result = await assignFeeTier("user-1", "tier-1", "admin-1");

    expect(result).toEqual({ error: "Upsert failed" });
    expect(mockInvalidate.adminPayments).not.toHaveBeenCalled();
  });

  it("passes fee_type through to upsert", async () => {
    mockUpsertResults.fee_assignments = { data: null, error: null };

    await assignFeeTier("user-1", "tier-1", "admin-1", "addon");

    const chain = getTableChain("fee_assignments");
    expect(chain.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ fee_type: "addon" }),
      expect.objectContaining({ onConflict: "user_id,fee_type,year" }),
    );
  });
});

describe("applyDiscount", () => {
  beforeEach(clearState);

  it("inserts discount and invalidates cache", async () => {
    mockInsertResults.discounts_applied = { data: null, error: null };

    const result = await applyDiscount("user-1", "code-1", "admin-1");

    expect(result).toEqual({ success: true });
    expect(mockFrom).toHaveBeenCalledWith("discounts_applied");
    expect(mockInvalidate.adminPayments).toHaveBeenCalled();
  });

  it("returns friendly error for duplicate discount (23505)", async () => {
    mockInsertResults.discounts_applied = {
      data: null,
      error: { message: "unique violation", code: "23505" },
    };

    const result = await applyDiscount("user-1", "code-1", "admin-1");

    expect(result).toEqual({
      error: "This discount has already been applied",
    });
    expect(mockInvalidate.adminPayments).not.toHaveBeenCalled();
  });

  it("returns raw error for other insert errors", async () => {
    mockInsertResults.discounts_applied = {
      data: null,
      error: { message: "Foreign key violation" },
    };

    const result = await applyDiscount("user-1", "code-1", "admin-1");

    expect(result).toEqual({ error: "Foreign key violation" });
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
