import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockFindFirstProfile } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockFindFirstProfile: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: new Proxy(
    { query: { profiles: { findFirst: mockFindFirstProfile } } },
    {
      get(target, prop) {
        if (prop === "query") return target.query;
        throw new Error("db should not be touched when finance gate fails");
      },
    },
  ),
}));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveYear: vi.fn(),
}));

vi.mock("@playa-os/portal-data/analytics", () => ({
  EVENTS: {},
  track: vi.fn(),
}));

vi.mock("@playa-os/portal-data/billing/refund-ledger", () => ({
  buildRefundablePaymentOptions: vi.fn(),
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminPayments: vi.fn() },
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logInfo: vi.fn() }));

vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  withErrorHandling: async (fn: () => Promise<unknown>) => {
    try {
      return { success: true, data: await fn() };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  },
}));

import { exportForMonarch, recordManualPayment } from "./actions";

describe("admin payments action finance gate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({
      orgId: "org-1",
      profileId: "admin-1",
      userId: "admin-1",
      role: "admin",
      email: "admin@test.com",
    });
    mockFindFirstProfile.mockResolvedValue({ role: "admin", adminRoles: [], isDeveloper: false });
  });

  it("calls requireAdminContext before finance sub-role check, fetching the profile only once", async () => {
    mockFindFirstProfile.mockResolvedValueOnce({ role: "member", adminRoles: [], isDeveloper: false });

    const formData = new FormData();
    formData.set("user_id", "user-1");
    formData.set("amount", "10");
    formData.set("method", "cash");

    const result = await recordManualPayment(formData);

    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
    expect(mockFindFirstProfile).toHaveBeenCalledTimes(1);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toMatch(/finance/i);
    }
  });

  it("denies exportForMonarch when the profile lacks the finance sub-role", async () => {
    mockFindFirstProfile.mockResolvedValueOnce({ role: "member", adminRoles: [], isDeveloper: false });

    const result = await exportForMonarch();

    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toMatch(/finance/i);
    }
  });
});
