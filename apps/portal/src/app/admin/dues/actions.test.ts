import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@playa-os/portal-auth/context", () => {
  const ctx = { orgId: "org-1", profileId: "user-1", role: "admin" };
  return {
    requireAdminContext: vi.fn().mockResolvedValue(ctx),
    requireOrgContext: vi.fn().mockResolvedValue(ctx),
  };
});

const { mockSelectLimit } = vi.hoisted(() => ({
  mockSelectLimit: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: mockSelectLimit,
        })),
      })),
    })),
  },
}));

// Schema NOT mocked — drizzle pgTable refs are import-safe and partial mocks
// break the transitive relations.ts load chain.

import { sendBulkPaymentNudge, sendPaymentNudge } from "./actions";

describe("sendPaymentNudge", () => {
  beforeEach(() => {
    mockSelectLimit.mockReset();
  });

  it("succeeds when member is found (third-party handles email)", async () => {
    mockSelectLimit.mockResolvedValueOnce([{ userId: "user-1" }]);
    const result = await sendPaymentNudge("user-1");
    expect(result.success).toBe(true);
  });

  it("returns error when member is not found", async () => {
    mockSelectLimit.mockResolvedValueOnce([]);
    const result = await sendPaymentNudge("nonexistent");
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toBe("Something went wrong. Please try again.");
    }
  });
});

describe("sendBulkPaymentNudge", () => {
  it("returns zero counts (third-party handles email)", async () => {
    const result = await sendBulkPaymentNudge(["u1", "u2"]);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data).toEqual({ sent: 0, failed: 0 });
  });

  it("returns zero counts for empty userIds", async () => {
    const result = await sendBulkPaymentNudge([]);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data).toEqual({ sent: 0, failed: 0 });
  });
});
