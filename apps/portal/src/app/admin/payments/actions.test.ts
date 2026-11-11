import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockFindFirstProfile, mockRequireReconciliationScope } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockFindFirstProfile: vi.fn(),
  mockRequireReconciliationScope: vi.fn(),
}));

vi.mock("@/lib/finance-payments-scope", () => ({
  requireFinanceReconciliationScope: mockRequireReconciliationScope,
  requireFinancePaymentsScope: vi.fn(),
  toPaymentScope: vi.fn(),
}));

vi.mock("@playa-os/portal-data/payments/admin", () => ({ applyAdminPaymentOperation: vi.fn() }));
vi.mock("@playa-os/portal-data/payments/dues-scope", () => ({
  applyProfileLifecycle: vi.fn().mockResolvedValue(true),
  lockProfileForLifecycle: vi.fn().mockResolvedValue("active"),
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

vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({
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

  it("refuses recordManualPayment through the finance scope gate before touching the db", async () => {
    mockRequireReconciliationScope.mockRejectedValueOnce(new Error("Finance role required"));

    const formData = new FormData();
    formData.set("user_id", "user-1");
    formData.set("amount", "10");
    formData.set("method", "cash");

    const result = await recordManualPayment("token-a", formData);

    expect(mockRequireReconciliationScope).toHaveBeenCalledWith("token-a");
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
