import { beforeEach, describe, expect, it, vi } from "vitest";

// ── Hoisted variables (available inside vi.mock factories) ──────────────────

const {
  mockInvalidate,
  mockHasAdminRole,
  mockAssertValidScholarshipTransition,
  mockSyncDiscountCodeUsage,
  mockDeactivateDiscountCode,
  mockReactivateDiscountCode,
  callResults,
  tableChains,
  mockFrom,
  mockRpc,
} = vi.hoisted(() => {
  const mockInvalidate = {
    adminScholarships: vi.fn(),
    settingsDiscounts: vi.fn(),
  };
  const mockHasAdminRole = vi.fn(() => Promise.resolve(true));
  const mockAssertValidScholarshipTransition = vi.fn();
  const mockSyncDiscountCodeUsage = vi.fn(() => Promise.resolve());
  const mockDeactivateDiscountCode = vi.fn(() => Promise.resolve());
  const mockReactivateDiscountCode = vi.fn(() => Promise.resolve());

  // Per-call results: an array of results consumed in order for each table
  const callResults: Record<string, Array<{ data: unknown; error: unknown }>> = {};

  function pushResult(table: string, data: unknown, error: unknown = null) {
    if (!callResults[table]) callResults[table] = [];
    callResults[table].push({ data, error });
  }

  function shiftResult(table: string) {
    const queue = callResults[table];
    if (queue && queue.length > 0) return queue.shift();
    return { data: null, error: null };
  }

  function makeChain(table: string) {
    const chain: Record<string, unknown> = {};
    chain.select = vi.fn(() => chain);
    chain.insert = vi.fn(() => chain);
    chain.update = vi.fn(() => chain);
    chain.delete = vi.fn(() => chain);
    chain.upsert = vi.fn(() => {
      const result = shiftResult(table);
      return {
        // biome-ignore lint/suspicious/noThenProperty: mock thenable for Supabase await
        then: (resolve: (v: unknown) => void) => resolve(result),
      };
    });
    chain.eq = vi.fn(() => chain);
    chain.in = vi.fn(() => chain);
    chain.single = vi.fn(() => {
      const result = shiftResult(table);
      return Promise.resolve(result);
    });
    // biome-ignore lint/suspicious/noThenProperty: mock thenable for Supabase await
    chain.then = (resolve: (v: unknown) => void) => {
      const result = shiftResult(table);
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
  const mockRpc = vi.fn(() => Promise.resolve({ error: null }));

  // Expose pushResult for tests
  return {
    mockInvalidate,
    mockHasAdminRole,
    mockAssertValidScholarshipTransition,
    mockSyncDiscountCodeUsage,
    mockDeactivateDiscountCode,
    mockReactivateDiscountCode,
    callResults,
    tableChains,
    mockFrom,
    mockRpc,
    pushResult,
  };
});

// ── Mocks (must be before imports) ──────────────────────────────────────────

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@/lib/cache", () => ({ invalidate: mockInvalidate }));

vi.mock("@/lib/auth/roles", () => ({
  hasAdminRole: (...args: unknown[]) => mockHasAdminRole(...args),
}));

vi.mock("@/lib/errors/handler", () => ({
  withErrorHandling: vi.fn(async (fn: () => Promise<unknown>, _opts?: unknown) => {
    try {
      const data = await fn();
      return { success: true, data };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      };
    }
  }),
}));

vi.mock("@/lib/errors/helpers", () => ({
  requireAuth: vi.fn(() => Promise.resolve({ id: "admin-123" })),
  unwrap: vi.fn((result: { data: unknown; error: unknown }, _label?: string) => {
    if (result.error) throw result.error;
    return result.data;
  }),
  unwrapMutation: vi.fn((result: { error: unknown }) => {
    if (result.error) throw result.error;
  }),
}));

vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));

vi.mock("@/lib/errors/errors", () => ({
  ConflictError: class ConflictError extends Error {
    code = "CONFLICT";
    constructor(msg: string) {
      super(msg);
      this.name = "ConflictError";
    }
  },
  ForbiddenError: class ForbiddenError extends Error {
    code = "FORBIDDEN";
    constructor(msg: string) {
      super(msg);
      this.name = "ForbiddenError";
    }
  },
}));

vi.mock("@/lib/contracts", () => ({
  assertValidScholarshipTransition: (...args: unknown[]) => mockAssertValidScholarshipTransition(...args),
}));

vi.mock("@/lib/services/scholarship-sync", () => ({
  syncDiscountCodeUsage: (...args: unknown[]) => mockSyncDiscountCodeUsage(...args),
  deactivateDiscountCode: (...args: unknown[]) => mockDeactivateDiscountCode(...args),
  reactivateDiscountCode: (...args: unknown[]) => mockReactivateDiscountCode(...args),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(() => ({
    from: mockFrom,
    rpc: mockRpc,
  })),
}));

// ── Helpers ─────────────────────────────────────────────────────────────────

function pushResult(table: string, data: unknown, error: unknown = null) {
  if (!callResults[table]) callResults[table] = [];
  callResults[table].push({ data, error });
}

function getTableChain(table: string) {
  return tableChains[table];
}

function clearState() {
  vi.clearAllMocks();
  for (const key of Object.keys(tableChains)) {
    delete tableChains[key];
  }
  for (const key of Object.keys(callResults)) {
    delete callResults[key];
  }
}

// ── Import actions under test ───────────────────────────────────────────────

import { createScholarship, deleteScholarship, getScholarshipStats, updateScholarshipStatus } from "./actions";

// ── Tests ───────────────────────────────────────────────────────────────────

describe("createScholarship", () => {
  beforeEach(clearState);

  it("creates discount code and scholarship, then invalidates caches", async () => {
    pushResult("discount_codes", { id: "dc-1", code: "CAMPSHIP" });
    pushResult("scholarships", {
      id: "sch-1",
      user_id: "u1",
      promo_code: "CAMPSHIP",
      discount_amount: 200,
      discount_code_id: "dc-1",
      status: "assigned",
      year: 2025,
    });

    const result = await createScholarship({
      userId: "u1",
      promoCode: "campship",
      discountAmount: 200,
      reason: "Need-based",
    });

    expect(result.success).toBe(true);
    expect(result.data).toEqual(
      expect.objectContaining({
        id: "sch-1",
        promo_code: "CAMPSHIP",
      }),
    );
    expect(mockFrom).toHaveBeenCalledWith("discount_codes");
    expect(mockFrom).toHaveBeenCalledWith("scholarships");
    expect(mockInvalidate.adminScholarships).toHaveBeenCalled();
    expect(mockInvalidate.settingsDiscounts).toHaveBeenCalled();
  });

  it("returns conflict error for duplicate promo code (23505)", async () => {
    pushResult("discount_codes", null, {
      message: "duplicate key",
      code: "23505",
    });

    const result = await createScholarship({
      userId: "u1",
      promoCode: "DUPE",
      discountAmount: 100,
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain("DUPE");
  });

  it("returns conflict error for duplicate promo code (message match)", async () => {
    pushResult("discount_codes", null, {
      message: "duplicate key value violates unique constraint",
    });

    const result = await createScholarship({
      userId: "u1",
      promoCode: "DUPE2",
      discountAmount: 100,
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain("DUPE2");
  });

  it("uppercases promo code", async () => {
    pushResult("discount_codes", { id: "dc-2", code: "LOWER" });
    pushResult("scholarships", {
      id: "sch-2",
      promo_code: "LOWER",
      status: "assigned",
    });

    await createScholarship({
      userId: "u1",
      promoCode: "lower",
      discountAmount: 50,
    });

    const codeChain = getTableChain("discount_codes");
    expect(codeChain.insert).toHaveBeenCalledWith(expect.objectContaining({ code: "LOWER" }));
  });

  it("requires scholarship admin role", async () => {
    mockHasAdminRole.mockResolvedValueOnce(false);

    const result = await createScholarship({
      userId: "u1",
      promoCode: "TEST",
      discountAmount: 100,
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain("Finance admin access required");
  });
});

describe("updateScholarshipStatus", () => {
  beforeEach(clearState);

  it("updates status and syncs discount code on used", async () => {
    pushResult("scholarships", {
      id: "sch-1",
      user_id: "u1",
      year: 2025,
      discount_code_id: "dc-1",
      status: "assigned",
    });
    pushResult("scholarships", {
      id: "sch-1",
      status: "used",
      used_at: "2025-06-01",
    });

    const result = await updateScholarshipStatus("sch-1", "used");

    expect(result.success).toBe(true);
    expect(mockAssertValidScholarshipTransition).toHaveBeenCalledWith("assigned", "used");
    expect(mockSyncDiscountCodeUsage).toHaveBeenCalledWith(expect.anything(), "dc-1", "u1", 2025);
    expect(mockInvalidate.adminScholarships).toHaveBeenCalled();
    expect(mockInvalidate.settingsDiscounts).toHaveBeenCalled();
  });

  it("deactivates discount code on expired", async () => {
    pushResult("scholarships", {
      id: "sch-2",
      user_id: "u2",
      year: 2025,
      discount_code_id: "dc-2",
      status: "assigned",
    });
    pushResult("scholarships", { id: "sch-2", status: "expired" });

    await updateScholarshipStatus("sch-2", "expired");

    expect(mockDeactivateDiscountCode).toHaveBeenCalledWith(expect.anything(), "dc-2");
    expect(mockSyncDiscountCodeUsage).not.toHaveBeenCalled();
  });

  it("reactivates discount code on assigned", async () => {
    pushResult("scholarships", {
      id: "sch-3",
      user_id: "u3",
      year: 2025,
      discount_code_id: "dc-3",
      status: "expired",
    });
    pushResult("scholarships", { id: "sch-3", status: "assigned" });

    mockAssertValidScholarshipTransition.mockImplementation(() => {
      // no-op: allow transition
    });

    await updateScholarshipStatus("sch-3", "assigned");

    expect(mockReactivateDiscountCode).toHaveBeenCalledWith(expect.anything(), "dc-3");
  });

  it("does not call sync when no discount_code_id", async () => {
    pushResult("scholarships", {
      id: "sch-4",
      user_id: "u4",
      year: 2025,
      discount_code_id: null,
      status: "assigned",
    });
    pushResult("scholarships", { id: "sch-4", status: "used" });

    await updateScholarshipStatus("sch-4", "used");

    expect(mockSyncDiscountCodeUsage).not.toHaveBeenCalled();
    expect(mockDeactivateDiscountCode).not.toHaveBeenCalled();
  });

  it("returns error when scholarship not found", async () => {
    pushResult("scholarships", null, { message: "not found" });

    const result = await updateScholarshipStatus("nonexistent", "used");

    expect(result.success).toBe(false);
  });
});

describe("deleteScholarship", () => {
  beforeEach(clearState);

  it("deletes scholarship and deactivates discount code", async () => {
    // Fetch existing
    pushResult("scholarships", {
      id: "sch-1",
      discount_code_id: "dc-1",
    });
    // Delete result (awaited via .then)
    pushResult("scholarships", null);

    const result = await deleteScholarship("sch-1");

    expect(result.success).toBe(true);
    expect(mockDeactivateDiscountCode).toHaveBeenCalledWith(expect.anything(), "dc-1");
    expect(mockInvalidate.adminScholarships).toHaveBeenCalled();
    expect(mockInvalidate.settingsDiscounts).toHaveBeenCalled();
  });

  it("does not deactivate code when scholarship has no discount_code_id", async () => {
    pushResult("scholarships", {
      id: "sch-2",
      discount_code_id: null,
    });
    pushResult("scholarships", null);

    await deleteScholarship("sch-2");

    expect(mockDeactivateDiscountCode).not.toHaveBeenCalled();
  });

  it("returns error when fetch fails", async () => {
    pushResult("scholarships", null, { message: "not found" });

    const result = await deleteScholarship("nonexistent");

    expect(result.success).toBe(false);
  });

  it("returns error when delete fails", async () => {
    pushResult("scholarships", {
      id: "sch-3",
      discount_code_id: "dc-3",
    });
    // Delete fails
    pushResult("scholarships", null, { message: "FK constraint" });

    const result = await deleteScholarship("sch-3");

    expect(result.success).toBe(false);
  });
});

describe("getScholarshipStats", () => {
  beforeEach(clearState);

  it("returns aggregated stats for the given year", async () => {
    callResults.scholarships = [
      {
        data: [
          { id: "s1", status: "assigned", discount_amount: 200 },
          { id: "s2", status: "used", discount_amount: 300 },
          { id: "s3", status: "expired", discount_amount: 150 },
          { id: "s4", status: "assigned", discount_amount: 100 },
        ],
        error: null,
      },
    ];

    const result = await getScholarshipStats(2025);

    expect(result.success).toBe(true);
    expect(result.data).toEqual({
      totalAssigned: 2,
      totalUsed: 1,
      totalExpired: 1,
      totalAmount: 750,
      usedAmount: 300,
    });
  });

  it("returns zeros when no scholarships exist", async () => {
    callResults.scholarships = [{ data: [], error: null }];

    const result = await getScholarshipStats();

    expect(result.success).toBe(true);
    expect(result.data).toEqual({
      totalAssigned: 0,
      totalUsed: 0,
      totalExpired: 0,
      totalAmount: 0,
      usedAmount: 0,
    });
  });

  it("returns error when query fails", async () => {
    callResults.scholarships = [{ data: null, error: { message: "DB error" } }];

    const result = await getScholarshipStats();

    expect(result.success).toBe(false);
  });

  it("defaults to current year when no year provided", async () => {
    callResults.scholarships = [{ data: [], error: null }];

    await getScholarshipStats();

    const chain = getTableChain("scholarships");
    expect(chain.eq).toHaveBeenCalledWith("year", new Date().getFullYear());
  });
});
