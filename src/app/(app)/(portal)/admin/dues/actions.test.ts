import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

// Mock auth helpers — actions now require admin context (V2) before any DB read.
vi.mock("@/lib/auth/clerk", () => {
  const ctx = { orgId: "org-1", profileId: "user-1", role: "admin" };
  return {
    requireAdminContext: vi.fn().mockResolvedValue(ctx),
    requireOrgContext: vi.fn().mockResolvedValue(ctx),
  };
});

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

// Drizzle mock helpers
const { mockSelectLimit } = vi.hoisted(() => ({
  mockSelectLimit: vi.fn(),
}));

vi.mock("@/lib/drizzle", () => ({
  db: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: mockSelectLimit,
        })),
      })),
    })),
  },
}));

// ── Import actions under test ───────────────────────────────────────────────

import { sendBulkPaymentNudge, sendPaymentNudge } from "./actions";

// ── Tests ───────────────────────────────────────────────────────────────────

describe("sendPaymentNudge", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("succeeds when member is found (no email/push — handled by third-party)", async () => {
    // .select().from().where().limit() resolves with rows
    mockSelectLimit.mockResolvedValueOnce([{ userId: "user-1" }]);

    const result = await sendPaymentNudge("user-1");

    expect(result.success).toBe(true);
  });

  it("returns error when member is not found", async () => {
    // .select().from().where().limit() resolves with empty array
    mockSelectLimit.mockResolvedValueOnce([]);

    const result = await sendPaymentNudge("nonexistent");

    expect(result.success).toBe(false);
    expect(result.error).toBe("Member not found");
  });
});

describe("sendBulkPaymentNudge", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns zero counts (no-op — handled by third-party)", async () => {
    const result = await sendBulkPaymentNudge(["u1", "u2"]);

    expect(result.success).toBe(true);
    expect(result.data).toEqual({ sent: 0, failed: 0 });
  });

  it("returns zero counts for empty userIds", async () => {
    const result = await sendBulkPaymentNudge([]);

    expect(result.success).toBe(true);
    expect(result.data).toEqual({ sent: 0, failed: 0 });
  });
});
