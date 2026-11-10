import { afterEach, assert, beforeEach, describe, expect, it, type Mock, vi } from "vitest";

// ── Hoisted variables (available inside vi.mock factories) ──────────────────

const {
  mockInvalidate,
  mockHasAdminRole,
  mockAssertValidScholarshipTransition,
  mockAssertScholarshipPaymentConsistency,
  mockSyncDiscountCodeUsage,
  mockDeactivateDiscountCode,
  mockReactivateDiscountCode,
  mockListDiscountCodes,
  mockGetDiscountCode,
  mockCreateDiscountCode,
  mockDeleteDiscountCode,
  mockUpdateDiscountCode,
  mockGivebutterClient,
  callResults,
  tableChains,
  mockFrom,
  mockRpc,
  mockLogError,
  mockLogWarning,
  mockRedirect,
} = vi.hoisted(() => {
  const mockInvalidate = {
    adminScholarships: vi.fn(),
  };
  const mockHasAdminRole = vi.fn((..._args: unknown[]) => Promise.resolve(true));
  const mockAssertValidScholarshipTransition = vi.fn();
  const mockAssertScholarshipPaymentConsistency = vi.fn<(...args: unknown[]) => void>();
  const mockSyncDiscountCodeUsage = vi.fn((..._args: unknown[]) => Promise.resolve());
  const mockDeactivateDiscountCode = vi.fn((..._args: unknown[]) => Promise.resolve());
  const mockReactivateDiscountCode = vi.fn((..._args: unknown[]) => Promise.resolve());
  const mockListDiscountCodes = vi.fn();
  const mockGetDiscountCode = vi.fn();
  const mockCreateDiscountCode = vi.fn();
  const mockDeleteDiscountCode = vi.fn();
  const mockUpdateDiscountCode = vi.fn();
  const mockGivebutterClient = vi.fn(function GivebutterClientMock() {
    return {
      listDiscountCodes: mockListDiscountCodes,
      getDiscountCode: mockGetDiscountCode,
      createDiscountCode: mockCreateDiscountCode,
      deleteDiscountCode: mockDeleteDiscountCode,
      updateDiscountCode: mockUpdateDiscountCode,
    };
  });

  // Per-call results: an array of results consumed in order for each table
  const callResults: Record<string, Array<{ data: unknown; error: unknown }>> = {};

  function pushResult(table: string, data: unknown, error: unknown = null) {
    if (!callResults[table]) callResults[table] = [];
    callResults[table].push({ data, error });
  }

  function shiftResult(table: string) {
    const queue = callResults[table];
    if (queue && queue.length > 0) return queue.shift();
    // getActiveBaseDuesCampaignId() resolves the base-dues campaign id before any
    // single discount-code op; default it to 999 so every code path can reach the
    // Givebutter client without each test having to enqueue a tier row.
    if (table === "givebutter_active_tier") return { data: [{ campaign_id: 999 }], error: null };
    return { data: null, error: null };
  }

  interface MockChain {
    select: Mock;
    insert: Mock;
    update: Mock;
    delete: Mock;
    upsert: Mock;
    eq: Mock;
    in: Mock;
    limit: Mock;
    single: Mock;
    then: (resolve: (v: unknown) => void) => void;
  }

  function makeChain(table: string) {
    const chain: MockChain = {
      select: vi.fn(() => chain),
      insert: vi.fn(() => chain),
      update: vi.fn(() => chain),
      delete: vi.fn(() => chain),
      upsert: vi.fn(() => {
        const result = shiftResult(table);
        return {
          // biome-ignore lint/suspicious/noThenProperty: mock thenable for Supabase await
          then: (resolve: (v: unknown) => void) => resolve(result),
        };
      }),
      eq: vi.fn(() => chain),
      in: vi.fn(() => chain),
      limit: vi.fn(() => chain),
      single: vi.fn(() => {
        const result = shiftResult(table);
        return Promise.resolve(result);
      }),
      // biome-ignore lint/suspicious/noThenProperty: mock thenable for Supabase await
      then: (resolve: (v: unknown) => void) => {
        const result = shiftResult(table);
        return resolve(result);
      },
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
  const mockRpc = vi.fn((..._args: unknown[]) =>
    Promise.resolve<{ error: { message: string } | null }>({ error: null }),
  );
  const mockLogError = vi.fn();
  const mockLogWarning = vi.fn();
  // Mirror Next.js behavior: redirect() throws so the action stops executing.
  const mockRedirect = vi.fn((_url: string) => {
    throw new Error("NEXT_REDIRECT");
  });

  // Expose pushResult for tests
  return {
    mockInvalidate,
    mockHasAdminRole,
    mockAssertValidScholarshipTransition,
    mockAssertScholarshipPaymentConsistency,
    mockSyncDiscountCodeUsage,
    mockDeactivateDiscountCode,
    mockReactivateDiscountCode,
    mockListDiscountCodes,
    mockGetDiscountCode,
    mockCreateDiscountCode,
    mockDeleteDiscountCode,
    mockUpdateDiscountCode,
    mockGivebutterClient,
    callResults,
    tableChains,
    mockFrom,
    mockRpc,
    mockLogError,
    mockLogWarning,
    mockRedirect,
    pushResult,
  };
});

// ── Mocks (must be before imports) ──────────────────────────────────────────

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("next/navigation", () => ({ redirect: (url: string) => mockRedirect(url) }));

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

vi.mock("@/lib/errors/logger", () => ({
  logError: (...args: unknown[]) => mockLogError(...args),
  logWarning: (...args: unknown[]) => mockLogWarning(...args),
}));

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

vi.mock("@/lib/contracts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/contracts")>();
  return {
    ...actual,
    assertValidScholarshipTransition: (...args: unknown[]) => mockAssertValidScholarshipTransition(...args),
  };
});

vi.mock("@/lib/contracts/cross-entity", () => ({
  assertScholarshipPaymentConsistency: (...args: unknown[]) => mockAssertScholarshipPaymentConsistency(...args),
}));

vi.mock("@/lib/services/scholarship-sync", () => ({
  syncDiscountCodeUsage: (...args: unknown[]) => mockSyncDiscountCodeUsage(...args),
  deactivateDiscountCode: (...args: unknown[]) => mockDeactivateDiscountCode(...args),
  reactivateDiscountCode: (...args: unknown[]) => mockReactivateDiscountCode(...args),
}));

vi.mock("@/lib/givebutter/client", () => ({
  GivebutterClient: mockGivebutterClient,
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

function makeGivebutterCode(overrides: Record<string, unknown> = {}) {
  return {
    id: 9001,
    campaign_id: 42,
    code: "CAMPSHIP",
    type: "fixed",
    amount: 200,
    used: 0,
    uses: 1,
    active: true,
    starts_at: null,
    expires_at: null,
    created_at: "2026-06-01T00:00:00.000Z",
    updated_at: "2026-06-01T00:00:00.000Z",
    ...overrides,
  };
}

function clearState() {
  vi.clearAllMocks();
  for (const key of Object.keys(tableChains)) {
    delete tableChains[key];
  }
  for (const key of Object.keys(callResults)) {
    delete callResults[key];
  }
  mockListDiscountCodes.mockResolvedValue({
    data: [],
    meta: { current_page: 1, last_page: 1, per_page: 20, total: 0 },
  });
  const defaultGivebutterCode = makeGivebutterCode();
  mockGetDiscountCode.mockResolvedValue(defaultGivebutterCode);
  mockCreateDiscountCode.mockResolvedValue(defaultGivebutterCode);
  mockDeleteDiscountCode.mockResolvedValue(undefined);
  mockUpdateDiscountCode.mockResolvedValue({
    ...defaultGivebutterCode,
    active: false,
  });
  mockGivebutterClient.mockImplementation(function GivebutterClientMock() {
    return {
      listDiscountCodes: mockListDiscountCodes,
      getDiscountCode: mockGetDiscountCode,
      createDiscountCode: mockCreateDiscountCode,
      deleteDiscountCode: mockDeleteDiscountCode,
      updateDiscountCode: mockUpdateDiscountCode,
    };
  });
}

// ── Import actions under test ───────────────────────────────────────────────

import {
  createScholarship,
  createScholarshipFromForm,
  deleteScholarship,
  deleteScholarshipFromForm,
  getScholarshipStats,
  markScholarshipExpired,
  markScholarshipUsed,
  refreshScholarshipFromGivebutter,
  updateScholarshipStatus,
} from "@/app/(portal)/admin/scholarships/actions";
import { NO_SUCCEEDED_PAYMENT_MESSAGE, PAYMENT_LOOKUP_DEGRADED_MESSAGE } from "@/lib/payments/succeeded-payments";

// ── Tests ───────────────────────────────────────────────────────────────────

afterEach(() => vi.unstubAllEnvs());

describe("createScholarship", () => {
  beforeEach(clearState);

  it("posts to Givebutter and inserts the local scholarship with the returned code id", async () => {
    pushResult("givebutter_active_tier", [{ campaign_id: 42, item_id: 100 }]);
    pushResult("givebutter_campaigns", [{ status: "active" }]);
    pushResult("scholarships", {
      id: "sch-1",
      user_id: "u1",
      promo_code: "CAMPSHIP",
      discount_amount: 200,
      givebutter_discount_code_id: 9001,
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
    assert(result.success);
    expect(result.data).toEqual(
      expect.objectContaining({
        id: "sch-1",
        promo_code: "CAMPSHIP",
      }),
    );
    expect(mockCreateDiscountCode).toHaveBeenCalledWith(42, {
      code: "CAMPSHIP",
      type: "fixed",
      amount: 200,
      uses: 1,
      items: [100],
      all_items: false,
      active: true,
    });
    expect(mockFrom).toHaveBeenCalledWith("scholarships");
    expect(getTableChain("scholarships").insert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "u1",
        promo_code: "CAMPSHIP",
        discount_amount: 200,
        givebutter_discount_code_id: 9001,
        givebutter_active: true,
        givebutter_used: 0,
        status: "assigned",
      }),
    );
    expect(mockInvalidate.adminScholarships).toHaveBeenCalled();
  });

  it("returns conflict error when the promo code already exists in Givebutter", async () => {
    pushResult("givebutter_active_tier", [{ campaign_id: 42, item_id: 100 }]);
    pushResult("givebutter_campaigns", [{ status: "active" }]);
    const { GivebutterApiError } = await import("@/lib/givebutter/errors");
    mockCreateDiscountCode.mockRejectedValueOnce(
      new GivebutterApiError("POST /campaigns/42/discount-codes failed: 422", 422, "validation", {
        errors: { code: ["The code has already been taken."] },
      }),
    );

    const result = await createScholarship({
      userId: "u1",
      promoCode: "DUPE",
      discountAmount: 100,
    });

    expect(result.success).toBe(false);
    assert(!result.success);
    expect(result.error).toContain('Promo code "DUPE" already exists in Givebutter');
    expect(mockFrom).not.toHaveBeenCalledWith("scholarships");
  });

  it("returns conflict error when Givebutter rejects the create as duplicate", async () => {
    pushResult("givebutter_active_tier", [{ campaign_id: 42, item_id: 100 }]);
    pushResult("givebutter_campaigns", [{ status: "active" }]);
    const { GivebutterApiError } = await import("@/lib/givebutter/errors");
    mockCreateDiscountCode.mockRejectedValueOnce(
      new GivebutterApiError("POST /campaigns/42/discount-codes failed: 422", 422, "validation", {
        message: "Validation failed",
        errors: [{ field: "code", message: "This discount code already exists" }],
      }),
    );

    const result = await createScholarship({
      userId: "u1",
      promoCode: "DUPE2",
      discountAmount: 100,
    });

    expect(result.success).toBe(false);
    assert(!result.success);
    expect(result.error).toContain('Promo code "DUPE2" already exists in Givebutter');
  });

  it("returns generic error when Givebutter rejects create with non-duplicate 422", async () => {
    pushResult("givebutter_active_tier", [{ campaign_id: 42, item_id: 100 }]);
    pushResult("givebutter_campaigns", [{ status: "active" }]);
    const { GivebutterApiError } = await import("@/lib/givebutter/errors");
    mockCreateDiscountCode.mockRejectedValueOnce(
      new GivebutterApiError("amount invalid", 422, "validation", { message: "amount must be positive" }),
    );

    const result = await createScholarship({
      userId: "u1",
      promoCode: "BADAMT",
      discountAmount: -1,
    });

    expect(result.success).toBe(false);
    assert(!result.success);
    expect(result.error).not.toContain("already exists in Givebutter");
    expect(result.error).toContain("amount invalid");
  });

  it("uppercases promo code", async () => {
    pushResult("givebutter_active_tier", [{ campaign_id: 42, item_id: 100 }]);
    pushResult("givebutter_campaigns", [{ status: "active" }]);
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

    expect(mockCreateDiscountCode).toHaveBeenCalledWith(42, expect.objectContaining({ code: "LOWER" }));
    expect(getTableChain("scholarships").insert).toHaveBeenCalledWith(expect.objectContaining({ promo_code: "LOWER" }));
  });

  it("rolls back the Givebutter code when local insert fails", async () => {
    pushResult("givebutter_active_tier", [{ campaign_id: 42, item_id: 100 }]);
    pushResult("givebutter_campaigns", [{ status: "active" }]);
    mockCreateDiscountCode.mockResolvedValueOnce({
      id: 9002,
      campaign_id: 42,
      code: "ROLLBACK",
      type: "fixed",
      amount: 100,
      used: 0,
      uses: 1,
      active: true,
      starts_at: null,
      expires_at: null,
      created_at: "2026-06-01T00:00:00.000Z",
      updated_at: "2026-06-01T00:00:00.000Z",
    });
    pushResult("scholarships", null, { message: "local insert failed" });

    const result = await createScholarship({
      userId: "u1",
      promoCode: "rollback",
      discountAmount: 100,
    });

    expect(result.success).toBe(false);
    expect(mockDeleteDiscountCode).toHaveBeenCalledWith(42, 9002);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("enqueues orphan cleanup when rollback delete also fails", async () => {
    pushResult("givebutter_active_tier", [{ campaign_id: 42, item_id: 100 }]);
    pushResult("givebutter_campaigns", [{ status: "active" }]);
    mockCreateDiscountCode.mockResolvedValueOnce({
      id: 9002,
      campaign_id: 42,
      code: "ORPHAN",
      type: "fixed",
      amount: 100,
      used: 0,
      uses: 1,
      active: true,
      starts_at: null,
      expires_at: null,
      created_at: "2026-06-01T00:00:00.000Z",
      updated_at: "2026-06-01T00:00:00.000Z",
    });
    mockDeleteDiscountCode.mockRejectedValueOnce(new Error("delete failed"));
    pushResult("scholarships", null, { message: "local insert failed" });

    const result = await createScholarship({
      userId: "u1",
      promoCode: "orphan",
      discountAmount: 100,
    });

    expect(result.success).toBe(false);
    expect(mockRpc).toHaveBeenCalledWith("givebutter_queue_send", {
      target_queue: "gb_orphan_code_cleanup",
      payload: expect.objectContaining({ gb_code_id: 9002, attempted_at: expect.any(String) }),
    });
    expect(mockLogError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        action: "createScholarship.rollbackDelete",
        extra: expect.objectContaining({ orphan_gb_code_id: 9002 }),
      }),
    );
  });

  it("requires scholarship admin role", async () => {
    mockHasAdminRole.mockResolvedValueOnce(false);

    const result = await createScholarship({
      userId: "u1",
      promoCode: "TEST",
      discountAmount: 100,
    });

    expect(result.success).toBe(false);
    assert(!result.success);
    expect(result.error).toContain("Finance admin access required");
  });

  it("blocks when maintenance mode active", async () => {
    vi.stubEnv("SCHOLARSHIPS_MAINTENANCE_MODE", "true");

    const result = await createScholarship({
      userId: "u1",
      promoCode: "TEST",
      discountAmount: 100,
    });

    expect(result.success).toBe(false);
    expect(result.success ? "" : result.error).toMatch(/maintenance/i);
    expect(mockFrom).not.toHaveBeenCalled();
  });
});

describe("updateScholarshipStatus", () => {
  beforeEach(clearState);

  it("updates status to used after verifying the Givebutter snapshot", async () => {
    mockGetDiscountCode.mockResolvedValueOnce(makeGivebutterCode({ used: 1 }));
    pushResult("scholarships", {
      id: "sch-1",
      user_id: "u1",
      year: 2025,
      givebutter_discount_code_id: 9001,
      status: "assigned",
    });
    pushResult("payments", [{ id: "pay-1" }]);
    pushResult("scholarships", {
      id: "sch-1",
      status: "used",
      used_at: "2025-06-01",
    });

    const result = await updateScholarshipStatus("sch-1", "used");

    expect(result.success).toBe(true);
    expect(mockAssertValidScholarshipTransition).toHaveBeenCalledWith("assigned", "used");
    expect(mockGetDiscountCode).toHaveBeenCalledWith(999, 9001);
    expect(getTableChain("scholarships").update).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "used",
        used_at: expect.any(String),
        givebutter_active: true,
        givebutter_used: 1,
        givebutter_last_synced_at: expect.any(String),
      }),
    );
    expect(mockInvalidate.adminScholarships).toHaveBeenCalled();
  });

  it("returns conflict when marking used before the Givebutter code is redeemed", async () => {
    mockGetDiscountCode.mockResolvedValueOnce(makeGivebutterCode({ used: 0 }));
    pushResult("scholarships", {
      id: "sch-unredeemed",
      user_id: "u-unredeemed",
      year: 2025,
      givebutter_discount_code_id: 9001,
      status: "assigned",
    });
    pushResult("payments", [{ id: "pay-1" }]);

    const result = await updateScholarshipStatus("sch-unredeemed", "used");

    expect(result.success).toBe(false);
    assert(!result.success);
    expect(result.error).toContain("Givebutter code has not been redeemed yet");
    expect(getTableChain("scholarships").update).not.toHaveBeenCalled();
  });

  it("deactivates Givebutter code on expired", async () => {
    pushResult("scholarships", {
      id: "sch-2",
      user_id: "u2",
      year: 2025,
      givebutter_discount_code_id: 9002,
      status: "assigned",
    });
    pushResult("scholarships", { id: "sch-2", status: "expired" });

    await updateScholarshipStatus("sch-2", "expired");

    expect(mockUpdateDiscountCode).toHaveBeenCalledWith(999, 9002, { active: false });
    expect(getTableChain("scholarships").update).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "expired",
        used_at: null,
        givebutter_active: false,
        givebutter_used: 0,
        givebutter_last_synced_at: expect.any(String),
      }),
    );
  });

  it("reactivates Givebutter code on assigned", async () => {
    mockUpdateDiscountCode.mockResolvedValueOnce({
      id: 9003,
      campaign_id: 42,
      code: "REACTIVATE",
      type: "fixed",
      amount: 200,
      used: 0,
      uses: 1,
      active: true,
      starts_at: null,
      expires_at: null,
      created_at: "2026-06-01T00:00:00.000Z",
      updated_at: "2026-06-01T00:00:00.000Z",
    });
    pushResult("scholarships", {
      id: "sch-3",
      user_id: "u3",
      year: 2025,
      givebutter_discount_code_id: 9003,
      status: "expired",
    });
    pushResult("scholarships", { id: "sch-3", status: "assigned" });

    mockAssertValidScholarshipTransition.mockImplementation(() => {
      // no-op: allow transition
    });

    await updateScholarshipStatus("sch-3", "assigned");

    expect(mockUpdateDiscountCode).toHaveBeenCalledWith(999, 9003, { active: true });
    expect(getTableChain("scholarships").update).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "assigned",
        used_at: null,
        givebutter_active: true,
        givebutter_used: 0,
        givebutter_last_synced_at: expect.any(String),
      }),
    );
  });

  it("rolls back the Givebutter code when the local status update fails", async () => {
    mockUpdateDiscountCode.mockResolvedValueOnce({
      id: 9004,
      campaign_id: 42,
      code: "ROLLBACK",
      type: "fixed",
      amount: 200,
      used: 0,
      uses: 1,
      active: true,
      starts_at: null,
      expires_at: null,
      created_at: "2026-06-01T00:00:00.000Z",
      updated_at: "2026-06-01T00:00:00.000Z",
    });
    pushResult("scholarships", {
      id: "sch-rollback",
      user_id: "u-rollback",
      year: 2025,
      givebutter_discount_code_id: 9004,
      status: "expired",
    });
    pushResult("scholarships", null, { message: "db failed" });

    const result = await updateScholarshipStatus("sch-rollback", "assigned");

    expect(result.success).toBe(false);
    expect(mockUpdateDiscountCode).toHaveBeenCalledWith(999, 9004, { active: true });
    expect(mockUpdateDiscountCode).toHaveBeenCalledWith(999, 9004, { active: false });
    expect(getTableChain("scholarships").update).toHaveBeenCalledTimes(1);
  });

  it("returns conflict when marking used without a Givebutter code", async () => {
    pushResult("scholarships", {
      id: "sch-4",
      user_id: "u4",
      year: 2025,
      givebutter_discount_code_id: null,
      status: "assigned",
    });
    pushResult("payments", [{ id: "pay-4" }]);

    const result = await updateScholarshipStatus("sch-4", "used");

    expect(result.success).toBe(false);
    assert(!result.success);
    expect(result.error).toContain("Scholarship has no Givebutter code linked");
    expect(getTableChain("scholarships").update).not.toHaveBeenCalled();
  });

  it("returns error when scholarship not found", async () => {
    pushResult("scholarships", null, { message: "not found" });

    const result = await updateScholarshipStatus("nonexistent", "used");

    expect(result.success).toBe(false);
  });

  it("throws when paymentsError is set (line 240 branch 13 arm 0)", async () => {
    pushResult("scholarships", {
      id: "sch-1",
      user_id: "u1",
      year: 2025,
      givebutter_discount_code_id: null,
      status: "assigned",
    });
    // payments query returns an error
    pushResult("payments", null, { message: "db connection failed" });

    const result = await updateScholarshipStatus("sch-1", "used");

    expect(result.success).toBe(false);
    assert(!result.success);
    expect(result.error).toContain("Failed to check payment status");
  });

  it("covers payments?.length ?? 0 right arm when payments is null (line 241 branch 14 arm 1)", async () => {
    mockGetDiscountCode.mockResolvedValueOnce(makeGivebutterCode({ used: 1 }));
    pushResult("scholarships", {
      id: "sch-2",
      user_id: "u2",
      year: 2025,
      givebutter_discount_code_id: 9002,
      status: "assigned",
    });
    // payments data is null with no error — triggers ?? 0 fallback
    pushResult("payments", null);
    pushResult("scholarships", { id: "sch-2", status: "used" });

    const result = await updateScholarshipStatus("sch-2", "used");

    expect(result.success).toBe(true);
    expect(mockAssertScholarshipPaymentConsistency).toHaveBeenCalledWith("used", false);
  });

  it("blocks when maintenance mode active", async () => {
    vi.stubEnv("SCHOLARSHIPS_MAINTENANCE_MODE", "true");

    const result = await updateScholarshipStatus("sch-1", "used");

    expect(result.success).toBe(false);
    expect(result.success ? "" : result.error).toMatch(/maintenance/i);
    expect(mockFrom).not.toHaveBeenCalled();
  });
});

describe("deleteScholarship", () => {
  beforeEach(clearState);

  it("deletes the Givebutter code before deleting the scholarship", async () => {
    pushResult("scholarships", {
      id: "sch-1",
      givebutter_discount_code_id: 9001,
    });
    pushResult("scholarships", null);

    const result = await deleteScholarship("sch-1");

    expect(result.success).toBe(true);
    expect(mockDeleteDiscountCode).toHaveBeenCalledWith(999, 9001);
    expect(mockDeleteDiscountCode.mock.invocationCallOrder[0]).toBeLessThan(
      getTableChain("scholarships").delete.mock.invocationCallOrder[0],
    );
    expect(mockInvalidate.adminScholarships).toHaveBeenCalled();
  });

  it("deletes locally when scholarship has no Givebutter code", async () => {
    pushResult("scholarships", {
      id: "sch-2",
      givebutter_discount_code_id: null,
    });
    pushResult("scholarships", null);

    await deleteScholarship("sch-2");

    expect(mockDeleteDiscountCode).not.toHaveBeenCalled();
    expect(getTableChain("scholarships").delete).toHaveBeenCalled();
  });

  it("continues local delete when the Givebutter code is already gone", async () => {
    pushResult("scholarships", {
      id: "sch-2",
      givebutter_discount_code_id: 9002,
    });
    const { GivebutterApiError } = await import("@/lib/givebutter/errors");
    mockDeleteDiscountCode.mockRejectedValueOnce(new GivebutterApiError("not found", 404, "not_found", null));
    pushResult("scholarships", null);

    const result = await deleteScholarship("sch-2");

    expect(result.success).toBe(true);
    expect(getTableChain("scholarships").delete).toHaveBeenCalled();
  });

  it("continues local delete when Givebutter refuses delete of a used code (422)", async () => {
    pushResult("scholarships", {
      id: "sch-used",
      givebutter_discount_code_id: 9011,
    });
    const { GivebutterApiError } = await import("@/lib/givebutter/errors");
    mockDeleteDiscountCode.mockRejectedValueOnce(
      new GivebutterApiError("DELETE failed: 422", 422, "validation", { message: "Cannot delete used code" }),
    );
    pushResult("scholarships", null);

    const result = await deleteScholarship("sch-used");

    expect(result.success).toBe(true);
    expect(getTableChain("scholarships").delete).toHaveBeenCalled();
    expect(mockRpc).not.toHaveBeenCalled();
    expect(mockLogError).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: "deleteScholarship.remoteDelete" }),
    );
  });

  it("queues orphan cleanup for unrecognized Givebutter 422 on delete", async () => {
    pushResult("scholarships", {
      id: "sch-422-other",
      givebutter_discount_code_id: 9012,
    });
    const { GivebutterApiError } = await import("@/lib/givebutter/errors");
    const remoteError = new GivebutterApiError("DELETE failed: 422", 422, "validation", {
      message: "amount must be positive",
    });
    mockDeleteDiscountCode.mockRejectedValueOnce(remoteError);
    mockRpc.mockResolvedValueOnce({ error: null });
    pushResult("scholarships", null);

    const result = await deleteScholarship("sch-422-other");

    expect(result.success).toBe(true);
    expect(mockRpc).toHaveBeenCalledWith("givebutter_queue_send", {
      target_queue: "gb_orphan_code_cleanup",
      payload: {
        gb_code_id: 9012,
        attempted_at: expect.any(String),
      },
    });
    expect(mockLogError).toHaveBeenCalledWith(remoteError, {
      action: "deleteScholarship.remoteDelete",
      extra: { orphan_gb_code_id: 9012 },
    });
    expect(getTableChain("scholarships").delete).toHaveBeenCalled();
  });

  it("returns error when fetch fails", async () => {
    pushResult("scholarships", null, { message: "not found" });

    const result = await deleteScholarship("nonexistent");

    expect(result.success).toBe(false);
  });

  it("returns error when delete fails", async () => {
    pushResult("scholarships", {
      id: "sch-3",
      givebutter_discount_code_id: 9003,
    });
    pushResult("scholarships", null, { message: "FK constraint" });

    const result = await deleteScholarship("sch-3");

    expect(result.success).toBe(false);
    expect(mockDeleteDiscountCode).toHaveBeenCalledWith(999, 9003);
  });

  it("queues orphan cleanup when remote delete fails before local delete", async () => {
    pushResult("scholarships", {
      id: "sch-4",
      givebutter_discount_code_id: 9004,
    });
    const remoteError = new Error("Givebutter unavailable");
    mockDeleteDiscountCode.mockRejectedValueOnce(remoteError);
    mockRpc.mockResolvedValueOnce({ error: null });
    pushResult("scholarships", null);

    const result = await deleteScholarship("sch-4");

    expect(result.success).toBe(true);
    expect(mockRpc).toHaveBeenCalledWith("givebutter_queue_send", {
      target_queue: "gb_orphan_code_cleanup",
      payload: {
        gb_code_id: 9004,
        attempted_at: expect.any(String),
      },
    });
    expect(mockLogError).toHaveBeenCalledWith(remoteError, {
      action: "deleteScholarship.remoteDelete",
      extra: { orphan_gb_code_id: 9004 },
    });
    expect(mockDeleteDiscountCode.mock.invocationCallOrder[0]).toBeLessThan(
      getTableChain("scholarships").delete.mock.invocationCallOrder[0],
    );
  });

  it("returns error when remote delete and orphan cleanup enqueue both fail", async () => {
    pushResult("scholarships", {
      id: "sch-5",
      givebutter_discount_code_id: 9005,
    });
    pushResult("scholarships", null);
    const remoteError = new Error("Givebutter unavailable");
    const enqueueError = { message: "queue unavailable" };
    mockDeleteDiscountCode.mockRejectedValueOnce(remoteError);
    mockRpc.mockResolvedValueOnce({ error: enqueueError });

    const result = await deleteScholarship("sch-5");

    expect(result.success).toBe(false);
    expect(getTableChain("scholarships").delete).not.toHaveBeenCalled();
    expect(mockLogError).toHaveBeenCalledWith(enqueueError, {
      action: "deleteScholarship.enqueueOrphanCleanup",
      extra: { orphan_gb_code_id: 9005, level: "critical" },
    });
  });

  it("blocks when maintenance mode active", async () => {
    vi.stubEnv("SCHOLARSHIPS_MAINTENANCE_MODE", "true");

    const result = await deleteScholarship("sch-1");

    expect(result.success).toBe(false);
    expect(result.success ? "" : result.error).toMatch(/maintenance/i);
    expect(mockFrom).not.toHaveBeenCalled();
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
    assert(result.success);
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
    assert(result.success);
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

describe("form wrapper actions", () => {
  beforeEach(clearState);

  it("createScholarshipFromForm exits early without finance role", async () => {
    mockHasAdminRole.mockResolvedValueOnce(false);

    const form = new FormData();
    form.set("user_id", "u1");
    form.set("promo_code", "oops");
    form.set("discount_amount", "100");

    await createScholarshipFromForm(form);

    expect(mockFrom).not.toHaveBeenCalled();
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it("createScholarshipFromForm redirects when creation fails", async () => {
    pushResult("discount_codes", null, { code: "23505", message: "duplicate key value" });
    pushResult("discount_codes", null, { code: "PGRST116", message: "no rows" });

    const form = new FormData();
    form.set("user_id", "u1");
    form.set("promo_code", "oops");
    form.set("discount_amount", "100");

    await expect(createScholarshipFromForm(form)).rejects.toThrow("NEXT_REDIRECT");

    expect(mockRedirect).toHaveBeenCalledWith(expect.stringContaining("/admin/scholarships?error="));
    expect(mockLogError).not.toHaveBeenCalled();
  });

  it("createScholarshipFromForm redirects when maintenance mode active", async () => {
    mockHasAdminRole.mockResolvedValueOnce(true);
    vi.stubEnv("SCHOLARSHIPS_MAINTENANCE_MODE", "true");

    const form = new FormData();
    form.set("user_id", "u1");
    form.set("promo_code", "CODE");
    form.set("discount_amount", "100");

    await expect(createScholarshipFromForm(form)).rejects.toThrow("NEXT_REDIRECT");

    expect(mockFrom).not.toHaveBeenCalled();
    expect(mockRedirect).toHaveBeenCalledWith(expect.stringMatching(/maintenance/i));
  });

  it("deleteScholarshipFromForm exits early without finance role", async () => {
    mockHasAdminRole.mockResolvedValueOnce(false);
    await deleteScholarshipFromForm("sch-nope");
    // Tighten short-circuit assertion: NO DB access at all on the early-exit path.
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("deleteScholarshipFromForm redirects when maintenance mode active", async () => {
    vi.stubEnv("SCHOLARSHIPS_MAINTENANCE_MODE", "true");

    await expect(deleteScholarshipFromForm("sch-1")).rejects.toThrow("NEXT_REDIRECT");

    expect(mockFrom).not.toHaveBeenCalled();
    expect(mockRedirect).toHaveBeenCalledWith(expect.stringMatching(/maintenance/i));
  });
});

describe("mark scholarship helpers", () => {
  beforeEach(clearState);

  it("markScholarshipExpired deactivates Givebutter before updating the local row", async () => {
    pushResult("scholarships", { id: "sch-1", givebutter_discount_code_id: 9001, status: "assigned" });
    pushResult("scholarships", { id: "sch-1", status: "expired" });

    await markScholarshipExpired("sch-1");

    expect(mockUpdateDiscountCode).toHaveBeenCalledWith(999, 9001, { active: false });
    expect(getTableChain("scholarships").update).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "expired",
        givebutter_active: false,
        givebutter_used: 0,
        givebutter_last_synced_at: expect.any(String),
      }),
    );
    expect(mockInvalidate.adminScholarships).toHaveBeenCalled();
  });

  it("markScholarshipExpired redirects when Givebutter deactivation fails", async () => {
    pushResult("scholarships", { id: "sch-1", givebutter_discount_code_id: 9001, status: "assigned" });
    mockUpdateDiscountCode.mockRejectedValueOnce(new Error("givebutter failed"));

    await expect(markScholarshipExpired("sch-1")).rejects.toThrow("NEXT_REDIRECT");

    expect(getTableChain("scholarships").update).not.toHaveBeenCalled();
    expect(mockRedirect).toHaveBeenCalledWith(expect.stringContaining("Failed%20to%20deactivate"));
  });

  it("markScholarshipExpired only updates status when no Givebutter discount code is linked", async () => {
    pushResult("scholarships", { id: "sch-1", givebutter_discount_code_id: null, status: "assigned" });
    pushResult("scholarships", { id: "sch-1", status: "expired" });

    await markScholarshipExpired("sch-1");

    expect(mockUpdateDiscountCode).not.toHaveBeenCalled();
    expect(getTableChain("scholarships").update).toHaveBeenCalledWith({ status: "expired" });
    expect(mockInvalidate.adminScholarships).toHaveBeenCalled();
  });

  it("markScholarshipExpired deactivates legacy discount codes when no Givebutter link is present", async () => {
    pushResult("scholarships", {
      id: "sch-legacy",
      discount_code_id: "dc-legacy",
      givebutter_discount_code_id: null,
      status: "assigned",
    });
    pushResult("scholarships", { id: "sch-legacy", status: "expired" });

    await markScholarshipExpired("sch-legacy");

    // No Givebutter API call for legacy rows without givebutter_discount_code_id.
    expect(mockUpdateDiscountCode).not.toHaveBeenCalled();
    expect(mockDeactivateDiscountCode).not.toHaveBeenCalled();
    expect(getTableChain("scholarships").update).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "expired",
      }),
    );
    expect(mockInvalidate.adminScholarships).toHaveBeenCalled();
  });

  it("markScholarshipExpired redirects when local sync fails after Givebutter deactivation", async () => {
    pushResult("scholarships", { id: "sch-1", givebutter_discount_code_id: 9001, status: "assigned" });
    pushResult("scholarships", null, { message: "update failed" });

    await expect(markScholarshipExpired("sch-1")).rejects.toThrow("NEXT_REDIRECT");

    expect(mockUpdateDiscountCode).toHaveBeenCalledWith(999, 9001, { active: false });
    expect(mockUpdateDiscountCode).toHaveBeenCalledWith(999, 9001, { active: true });
    expect(mockLogError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "update failed" }),
      expect.objectContaining({ action: "markScholarshipExpired" }),
    );
    expect(mockRedirect).toHaveBeenCalledWith(
      expect.stringContaining("local%20scholarship%20row%20failed%20to%20sync"),
    );
    expect(mockInvalidate.adminScholarships).not.toHaveBeenCalled();
  });

  it("markScholarshipExpired redirects when maintenance mode active", async () => {
    vi.stubEnv("SCHOLARSHIPS_MAINTENANCE_MODE", "true");

    await expect(markScholarshipExpired("sch-1")).rejects.toThrow("NEXT_REDIRECT");

    expect(mockFrom).not.toHaveBeenCalled();
    expect(mockRedirect).toHaveBeenCalledWith(expect.stringMatching(/maintenance/i));
  });

  it("markScholarshipExpired redirects when Givebutter is not configured", async () => {
    pushResult("scholarships", { id: "sch-1", givebutter_discount_code_id: 9001, status: "assigned" });
    mockGivebutterClient.mockImplementationOnce(function GivebutterClientNotConfigured() {
      throw new Error("GIVEBUTTER_API_TOKEN not configured");
    });

    await expect(markScholarshipExpired("sch-1")).rejects.toThrow("NEXT_REDIRECT");

    expect(mockRedirect).toHaveBeenCalledWith(expect.stringContaining("Givebutter%20is%20not%20configured"));
    expect(mockFrom).toHaveBeenCalledWith("scholarships");
  });

  it("markScholarshipUsed redirects with error param when member has no succeeded payment", async () => {
    pushResult("scholarships", {
      id: "sch-2",
      user_id: "u2",
      year: 2025,
      givebutter_discount_code_id: 9002,
      status: "assigned",
    });
    // Empty payments → action should redirect, not throw via the contract.
    pushResult("payments", []);

    await expect(markScholarshipUsed("sch-2")).rejects.toThrow("NEXT_REDIRECT");

    const scholarshipsChain = getTableChain("scholarships");
    expect(scholarshipsChain.update).not.toHaveBeenCalled();
    expect(mockLogError).not.toHaveBeenCalled();

    expect(mockRedirect).toHaveBeenCalledTimes(1);
    expect(mockRedirect).toHaveBeenCalledWith(
      `/admin/scholarships?error=${encodeURIComponent(NO_SUCCEEDED_PAYMENT_MESSAGE)}`,
    );
  });

  it("markScholarshipUsed redirects when maintenance mode active", async () => {
    vi.stubEnv("SCHOLARSHIPS_MAINTENANCE_MODE", "true");

    await expect(markScholarshipUsed("sch-1")).rejects.toThrow("NEXT_REDIRECT");

    expect(mockFrom).not.toHaveBeenCalled();
    expect(mockRedirect).toHaveBeenCalledWith(expect.stringMatching(/maintenance/i));
  });

  it("markScholarshipUsed redirects with a distinct banner and logs when payment lookup fails", async () => {
    pushResult("scholarships", {
      id: "sch-3",
      user_id: "u3",
      year: 2025,
      givebutter_discount_code_id: 9003,
      status: "assigned",
    });
    // Infra failure on the payments read — error field non-null.
    pushResult("payments", null, { message: "permission denied" });

    await expect(markScholarshipUsed("sch-3")).rejects.toThrow("NEXT_REDIRECT");

    const scholarshipsChain = getTableChain("scholarships");
    expect(scholarshipsChain.update).not.toHaveBeenCalled();

    // Infra failure must be logged so admins can investigate.
    expect(mockLogError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "permission denied" }),
      expect.objectContaining({
        action: "markScholarshipUsed.hasSucceededPayment",
        extra: expect.objectContaining({
          step: "hasSucceededPayment",
          scholarshipId: "sch-3",
          userId: "u3",
        }),
      }),
    );

    // Distinct redirect banner so the admin knows to retry, not assume "no payment yet".
    expect(mockRedirect).toHaveBeenCalledTimes(1);
    expect(mockRedirect).toHaveBeenCalledWith(
      `/admin/scholarships?error=${encodeURIComponent(PAYMENT_LOOKUP_DEGRADED_MESSAGE)}`,
    );
  });

  it("markScholarshipUsed exits early without finance role", async () => {
    mockHasAdminRole.mockResolvedValueOnce(false);
    await markScholarshipUsed("sch-nope");
    // No DB access, no redirect — pure short-circuit.
    expect(mockFrom).not.toHaveBeenCalled();
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it("markScholarshipUsed logs and bails on scholarship fetch error", async () => {
    pushResult("scholarships", null, { message: "scholarship fetch failed" });
    await markScholarshipUsed("sch-fetch-err");

    expect(mockLogError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "scholarship fetch failed" }),
      expect.objectContaining({ action: "markScholarshipUsed" }),
    );
    expect(mockRedirect).not.toHaveBeenCalled();
    const scholarshipsChain = getTableChain("scholarships");
    expect(scholarshipsChain.update).not.toHaveBeenCalled();
  });

  it("markScholarshipUsed verifies Givebutter and updates the local snapshot on success", async () => {
    mockGetDiscountCode.mockResolvedValueOnce(makeGivebutterCode({ used: 1 }));
    pushResult("scholarships", {
      id: "sch-ok",
      user_id: "u-ok",
      year: 2026,
      givebutter_discount_code_id: 9001,
      status: "assigned",
    });
    pushResult("payments", [{ id: "p1" }]);
    pushResult("scholarships", { id: "sch-ok", status: "used", used_at: "2026-05-07T00:00:00Z" });

    await markScholarshipUsed("sch-ok");

    const scholarshipsChain = getTableChain("scholarships");
    expect(mockGetDiscountCode).toHaveBeenCalledWith(999, 9001);
    expect(scholarshipsChain.update).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "used",
        used_at: expect.any(String),
        givebutter_active: true,
        givebutter_used: 1,
        givebutter_last_synced_at: expect.any(String),
      }),
    );
    expect(mockInvalidate.adminScholarships).toHaveBeenCalled();
    expect(mockRedirect).not.toHaveBeenCalled();
    expect(mockLogError).not.toHaveBeenCalled();
  });

  it("markScholarshipUsed redirects when no Givebutter code is linked", async () => {
    pushResult("scholarships", {
      id: "sch-missing-link",
      user_id: "u-missing-link",
      year: 2026,
      givebutter_discount_code_id: null,
      status: "assigned",
    });
    pushResult("payments", [{ id: "p1" }]);

    await expect(markScholarshipUsed("sch-missing-link")).rejects.toThrow("NEXT_REDIRECT");

    expect(mockGetDiscountCode).not.toHaveBeenCalled();
    expect(getTableChain("scholarships").update).not.toHaveBeenCalled();
    expect(mockRedirect).toHaveBeenCalledWith(expect.stringContaining("Scholarship%20has%20no%20Givebutter%20code"));
  });

  it("markScholarshipUsed redirects when Givebutter is not configured", async () => {
    pushResult("scholarships", {
      id: "sch-config",
      user_id: "u-config",
      year: 2026,
      givebutter_discount_code_id: 9001,
      status: "assigned",
    });
    pushResult("payments", [{ id: "p1" }]);
    mockGivebutterClient.mockImplementationOnce(function GivebutterClientNotConfigured() {
      throw new Error("GIVEBUTTER_API_TOKEN not configured");
    });

    await expect(markScholarshipUsed("sch-config")).rejects.toThrow("NEXT_REDIRECT");

    expect(mockFrom).toHaveBeenCalledWith("scholarships");
    expect(mockRedirect).toHaveBeenCalledWith(expect.stringContaining("Givebutter%20is%20not%20configured"));
  });

  it("markScholarshipUsed redirects when Givebutter verification fails", async () => {
    pushResult("scholarships", {
      id: "sch-gb-fail",
      user_id: "u-gb-fail",
      year: 2026,
      givebutter_discount_code_id: 9001,
      status: "assigned",
    });
    pushResult("payments", [{ id: "p1" }]);
    mockGetDiscountCode.mockRejectedValueOnce(new Error("givebutter down"));

    await expect(markScholarshipUsed("sch-gb-fail")).rejects.toThrow("NEXT_REDIRECT");

    expect(getTableChain("scholarships").update).not.toHaveBeenCalled();
    expect(mockLogError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ action: "markScholarshipUsed.getDiscountCode" }),
    );
    expect(mockRedirect).toHaveBeenCalledWith(expect.stringContaining("Failed%20to%20verify"));
  });

  it("markScholarshipUsed redirects when the Givebutter code has not been redeemed", async () => {
    pushResult("scholarships", {
      id: "sch-unredeemed",
      user_id: "u-unredeemed",
      year: 2026,
      givebutter_discount_code_id: 9001,
      status: "assigned",
    });
    pushResult("payments", [{ id: "p1" }]);
    mockGetDiscountCode.mockResolvedValueOnce(makeGivebutterCode({ used: 0 }));

    await expect(markScholarshipUsed("sch-unredeemed")).rejects.toThrow("NEXT_REDIRECT");

    expect(getTableChain("scholarships").update).not.toHaveBeenCalled();
    expect(mockRedirect).toHaveBeenCalledWith(
      expect.stringContaining("Givebutter%20code%20has%20not%20been%20redeemed"),
    );
  });

  it("markScholarshipUsed logs and bails on update error after passing precondition", async () => {
    mockGetDiscountCode.mockResolvedValueOnce(makeGivebutterCode({ used: 1 }));
    pushResult("scholarships", {
      id: "sch-upd-err",
      user_id: "u-upd",
      year: 2026,
      givebutter_discount_code_id: 9001,
      status: "assigned",
    });
    pushResult("payments", [{ id: "p1" }]);
    pushResult("scholarships", null, { message: "update failed" });

    await markScholarshipUsed("sch-upd-err");

    expect(mockLogError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "update failed" }),
      expect.objectContaining({ action: "markScholarshipUsed" }),
    );
    expect(mockInvalidate.adminScholarships).not.toHaveBeenCalled();
  });
});

describe("refreshScholarshipFromGivebutter", () => {
  beforeEach(clearState);

  it("refreshes the local Givebutter snapshot", async () => {
    mockGetDiscountCode.mockResolvedValueOnce({
      id: 9010,
      campaign_id: 42,
      code: "REFRESH",
      type: "fixed",
      amount: 200,
      used: 1,
      uses: 1,
      active: false,
      starts_at: null,
      expires_at: null,
      created_at: "2026-06-01T00:00:00.000Z",
      updated_at: "2026-06-02T00:00:00.000Z",
    });
    pushResult("scholarships", { id: "sch-refresh", givebutter_discount_code_id: 9010 });
    pushResult("scholarships", { id: "sch-refresh" });

    const result = await refreshScholarshipFromGivebutter("sch-refresh");

    expect(result.success).toBe(true);
    assert(result.success);
    expect(result.data).toEqual({ givebutter_active: false, givebutter_used: 1 });
    expect(mockGetDiscountCode).toHaveBeenCalledWith(999, 9010);
    expect(getTableChain("scholarships").update).toHaveBeenCalledWith(
      expect.objectContaining({
        givebutter_active: false,
        givebutter_used: 1,
        givebutter_last_synced_at: expect.any(String),
      }),
    );
    expect(mockInvalidate.adminScholarships).toHaveBeenCalled();
  });

  it("returns conflict when no Givebutter code is linked", async () => {
    pushResult("scholarships", { id: "sch-refresh", givebutter_discount_code_id: null });

    const result = await refreshScholarshipFromGivebutter("sch-refresh");

    expect(result.success).toBe(false);
    assert(!result.success);
    expect(result.error).toContain("No Givebutter code linked");
    expect(mockGetDiscountCode).not.toHaveBeenCalled();
    expect(getTableChain("scholarships").update).not.toHaveBeenCalled();
  });

  it("returns an error when refresh update affects no rows", async () => {
    pushResult("scholarships", { id: "sch-refresh", givebutter_discount_code_id: 9010 });
    pushResult("scholarships", null);

    const result = await refreshScholarshipFromGivebutter("sch-refresh");

    expect(result.success).toBe(false);
    assert(!result.success);
    expect(result.error).toContain("Scholarship refresh update affected 0 rows");
    expect(mockInvalidate.adminScholarships).not.toHaveBeenCalled();
  });

  it("blocks when maintenance mode active", async () => {
    vi.stubEnv("SCHOLARSHIPS_MAINTENANCE_MODE", "true");

    const result = await refreshScholarshipFromGivebutter("sch-refresh");

    expect(result.success).toBe(false);
    expect(result.success ? "" : result.error).toMatch(/maintenance/i);
    expect(mockFrom).not.toHaveBeenCalled();
    expect(mockGetDiscountCode).not.toHaveBeenCalled();
  });

  it("returns error when the local snapshot update fails", async () => {
    pushResult("scholarships", { id: "sch-refresh", givebutter_discount_code_id: 9001 });
    pushResult("scholarships", null, { message: "update failed" });

    const result = await refreshScholarshipFromGivebutter("sch-refresh");

    expect(result.success).toBe(false);
    assert(!result.success);
    expect(result.error).toContain("update failed");
    expect(mockInvalidate.adminScholarships).not.toHaveBeenCalled();
  });
});
