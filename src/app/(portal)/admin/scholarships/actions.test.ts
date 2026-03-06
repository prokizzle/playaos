import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

// Mock analytics
vi.mock("@/lib/analytics", () => ({
  EVENTS: {
    SCHOLARSHIP_CREATED: "Scholarship Created",
    SCHOLARSHIP_STATUS_UPDATED: "Scholarship Status Updated",
  },
  track: vi.fn(),
}));

// Mock cache
vi.mock("@/lib/cache", () => ({
  invalidate: {
    adminScholarships: vi.fn(),
    settingsDiscounts: vi.fn(),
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

// Mock requireAuth
vi.mock("@/lib/errors/helpers", () => ({
  requireAuth: vi.fn().mockResolvedValue({ id: "admin-123", email: "admin@example.com", role: "admin" }),
}));

// Mock logger
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));

// Mock errors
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
  NotFoundError: class NotFoundError extends Error {
    code = "NOT_FOUND";
    constructor(resource: string, id?: string) {
      super(id ? `${resource} not found: ${id}` : `${resource} not found`);
      this.name = "NotFoundError";
    }
  },
}));

// Mock withErrorHandling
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

// Mock contracts
vi.mock("@/lib/contracts", () => ({
  assertValidScholarshipTransition: vi.fn(),
}));

// Mock scholarship-sync service
vi.mock("@/lib/services/scholarship-sync", () => ({
  syncDiscountCodeUsage: vi.fn().mockResolvedValue(undefined),
  deactivateDiscountCode: vi.fn().mockResolvedValue(undefined),
  reactivateDiscountCode: vi.fn().mockResolvedValue(undefined),
}));

// Drizzle mock helpers
const mockFindFirst = vi.fn();
const mockFindMany = vi.fn();
const mockInsertValues = vi.fn();
const mockInsertReturning = vi.fn();
const mockUpdateWhere = vi.fn();
const mockUpdateReturning = vi.fn();
const mockDeleteWhere = vi.fn();

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      scholarships: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
        findMany: (...args: unknown[]) => mockFindMany(...args),
      },
    },
    insert: () => ({
      values: (...args: unknown[]) => {
        mockInsertValues(...args);
        return {
          returning: mockInsertReturning,
        };
      },
    }),
    update: () => ({
      set: () => ({
        where: (...args: unknown[]) => {
          mockUpdateWhere(...args);
          return { returning: mockUpdateReturning };
        },
      }),
    }),
    delete: () => ({
      where: (...args: unknown[]) => mockDeleteWhere(...args),
    }),
  },
}));

import { invalidate } from "@/lib/cache";
import { assertValidScholarshipTransition } from "@/lib/contracts";
import { hasAdminRole } from "@/lib/auth/roles";
import { syncDiscountCodeUsage, deactivateDiscountCode, reactivateDiscountCode } from "@/lib/services/scholarship-sync";

import { createScholarship, deleteScholarship, getScholarshipStats, updateScholarshipStatus } from "./actions";

// ── Tests ─────────────────────────────────────────────────────────────────

describe("createScholarship", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Default: discount code insert succeeds, scholarship insert succeeds
    mockInsertReturning.mockResolvedValue([{ id: "dc-1", code: "CAMPSHIP" }]);
    mockFindFirst.mockResolvedValue(null);
  });

  it("creates discount code and scholarship, then invalidates caches", async () => {
    // First insert: discount code, second insert: scholarship
    mockInsertReturning
      .mockResolvedValueOnce([{ id: "dc-1", code: "CAMPSHIP" }])
      .mockResolvedValueOnce([{
        id: "sch-1",
        userId: "u1",
        promoCode: "CAMPSHIP",
        discountAmount: "200",
        discountCodeId: "dc-1",
        status: "assigned",
        year: 2025,
      }]);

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
        promoCode: "CAMPSHIP",
      }),
    );
    expect(mockInsertValues).toHaveBeenCalledTimes(2);
    expect(invalidate.adminScholarships).toHaveBeenCalled();
    expect(invalidate.settingsDiscounts).toHaveBeenCalled();
  });

  it("returns conflict error for duplicate promo code (23505)", async () => {
    mockInsertReturning.mockRejectedValueOnce(new Error("23505 unique constraint violation"));

    const result = await createScholarship({
      userId: "u1",
      promoCode: "DUPE",
      discountAmount: 100,
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain("DUPE");
  });

  it("returns conflict error for duplicate promo code (message match)", async () => {
    mockInsertReturning.mockRejectedValueOnce(new Error("duplicate key value violates unique constraint"));

    const result = await createScholarship({
      userId: "u1",
      promoCode: "DUPE2",
      discountAmount: 100,
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain("DUPE2");
  });

  it("uppercases promo code", async () => {
    mockInsertReturning
      .mockResolvedValueOnce([{ id: "dc-2", code: "LOWER" }])
      .mockResolvedValueOnce([{
        id: "sch-2",
        promoCode: "LOWER",
        status: "assigned",
      }]);

    await createScholarship({
      userId: "u1",
      promoCode: "lower",
      discountAmount: 50,
    });

    // The inserted values should have uppercased code
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ code: "LOWER" }),
    );
  });

  it("requires scholarship admin role", async () => {
    vi.mocked(hasAdminRole).mockResolvedValueOnce(false);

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
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateReturning.mockResolvedValue([{ id: "sch-1", status: "used" }]);
  });

  it("updates status and syncs discount code on used", async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: "sch-1",
      userId: "u1",
      year: 2025,
      discountCodeId: "dc-1",
      status: "assigned",
    });
    mockUpdateReturning.mockResolvedValueOnce([{ id: "sch-1", status: "used", usedAt: "2025-06-01" }]);

    const result = await updateScholarshipStatus("sch-1", "used");

    expect(result.success).toBe(true);
    expect(assertValidScholarshipTransition).toHaveBeenCalledWith("assigned", "used");
    expect(syncDiscountCodeUsage).toHaveBeenCalledWith("dc-1", "u1", 2025, "org-1");
    expect(invalidate.adminScholarships).toHaveBeenCalled();
    expect(invalidate.settingsDiscounts).toHaveBeenCalled();
  });

  it("deactivates discount code on expired", async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: "sch-2",
      userId: "u2",
      year: 2025,
      discountCodeId: "dc-2",
      status: "assigned",
    });
    mockUpdateReturning.mockResolvedValueOnce([{ id: "sch-2", status: "expired" }]);

    await updateScholarshipStatus("sch-2", "expired");

    expect(deactivateDiscountCode).toHaveBeenCalledWith("dc-2");
    expect(syncDiscountCodeUsage).not.toHaveBeenCalled();
  });

  it("reactivates discount code on assigned", async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: "sch-3",
      userId: "u3",
      year: 2025,
      discountCodeId: "dc-3",
      status: "expired",
    });
    mockUpdateReturning.mockResolvedValueOnce([{ id: "sch-3", status: "assigned" }]);

    await updateScholarshipStatus("sch-3", "assigned");

    expect(reactivateDiscountCode).toHaveBeenCalledWith("dc-3");
  });

  it("does not call sync when no discount_code_id", async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: "sch-4",
      userId: "u4",
      year: 2025,
      discountCodeId: null,
      status: "assigned",
    });
    mockUpdateReturning.mockResolvedValueOnce([{ id: "sch-4", status: "used" }]);

    await updateScholarshipStatus("sch-4", "used");

    expect(syncDiscountCodeUsage).not.toHaveBeenCalled();
    expect(deactivateDiscountCode).not.toHaveBeenCalled();
  });

  it("returns error when scholarship not found", async () => {
    mockFindFirst.mockResolvedValueOnce(null);

    const result = await updateScholarshipStatus("nonexistent", "used");

    expect(result.success).toBe(false);
  });
});

describe("deleteScholarship", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDeleteWhere.mockResolvedValue(undefined);
  });

  it("deletes scholarship and deactivates discount code", async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: "sch-1",
      discountCodeId: "dc-1",
    });

    const result = await deleteScholarship("sch-1");

    expect(result.success).toBe(true);
    expect(deactivateDiscountCode).toHaveBeenCalledWith("dc-1");
    expect(invalidate.adminScholarships).toHaveBeenCalled();
    expect(invalidate.settingsDiscounts).toHaveBeenCalled();
  });

  it("does not deactivate code when scholarship has no discount_code_id", async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: "sch-2",
      discountCodeId: null,
    });

    await deleteScholarship("sch-2");

    expect(deactivateDiscountCode).not.toHaveBeenCalled();
  });

  it("returns error when fetch fails", async () => {
    mockFindFirst.mockResolvedValueOnce(null);

    const result = await deleteScholarship("nonexistent");

    expect(result.success).toBe(false);
  });

  it("returns error when delete fails", async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: "sch-3",
      discountCodeId: "dc-3",
    });
    mockDeleteWhere.mockRejectedValueOnce(new Error("FK constraint"));

    const result = await deleteScholarship("sch-3");

    expect(result.success).toBe(false);
  });
});

describe("getScholarshipStats", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns aggregated stats for the given year", async () => {
    mockFindMany.mockResolvedValueOnce([
      { id: "s1", status: "assigned", discountAmount: "200" },
      { id: "s2", status: "used", discountAmount: "300" },
      { id: "s3", status: "expired", discountAmount: "150" },
      { id: "s4", status: "assigned", discountAmount: "100" },
    ]);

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
    mockFindMany.mockResolvedValueOnce([]);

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
    mockFindMany.mockRejectedValueOnce(new Error("DB error"));

    const result = await getScholarshipStats();

    expect(result.success).toBe(false);
  });

  it("defaults to current year when no year provided", async () => {
    mockFindMany.mockResolvedValueOnce([]);

    await getScholarshipStats();

    expect(mockFindMany).toHaveBeenCalled();
  });
});
