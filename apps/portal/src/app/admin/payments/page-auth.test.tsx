import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockHasAdminRole, mockGetActiveYear, mockRedirect } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockHasAdminRole: vi.fn(),
  mockGetActiveYear: vi.fn(),
  mockRedirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: mockHasAdminRole }));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveYear: mockGetActiveYear,
  getPlanningYear: vi.fn().mockResolvedValue(null),
}));

vi.mock("@playa-os/portal-data/billing/refund-ledger", () => ({
  buildRefundablePaymentOptions: vi.fn().mockReturnValue([]),
}));

vi.mock("next/navigation", () => ({ redirect: mockRedirect }));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: new Proxy(
    {},
    {
      get() {
        throw new Error("db should not be touched in gate-only tests");
      },
    },
  ),
}));

vi.mock("@playa-os/db/schema", () => ({
  duesPayments: {},
  duesSummary: {},
  payments: {},
  profiles: {},
}));

vi.mock("@playa-os/portal-ui/admin/no-active-year-banner", () => ({
  NoActiveYearBanner: ({ children }: { children?: ReactNode }) => children ?? null,
}));

vi.mock("@playa-os/portal-ui/admin/record-payment-dialog", () => ({ RecordPaymentDialog: () => null }));
vi.mock("@playa-os/portal-ui/admin/record-refund-dialog", () => ({ RecordRefundDialog: () => null }));
vi.mock("./monarch-export-button", () => ({ MonarchExportButton: () => null }));
vi.mock("./payments-dashboard-wrapper", () => ({ PaymentsDashboardWrapper: () => null }));
vi.mock("./actions", () => ({
  exportForMonarch: vi.fn(),
  recordManualPayment: vi.fn(),
  recordRefund: vi.fn(),
}));

const { default: AdminTransactionsPage } = await import("./page");

describe("admin payments page gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
    mockHasAdminRole.mockResolvedValue(true);
    mockGetActiveYear.mockResolvedValue(null);
  });

  it("gates entry with requireAdminContext (§V.V2)", async () => {
    try {
      await AdminTransactionsPage();
    } catch {
      // page may redirect or return early when no active year — both fine
    }
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });

  it("redirects to /admin when finance role is missing", async () => {
    mockHasAdminRole.mockResolvedValueOnce(false);

    try {
      await AdminTransactionsPage();
    } catch (e) {
      expect((e as Error).message).toBe("NEXT_REDIRECT");
    }

    expect(mockRedirect).toHaveBeenCalledWith("/admin");
  });
});
