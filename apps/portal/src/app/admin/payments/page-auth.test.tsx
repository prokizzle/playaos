import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetPageScope, mockRedirect, mockScopeUnavailable } = vi.hoisted(() => ({
  mockGetPageScope: vi.fn(),
  mockRedirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
  mockScopeUnavailable: vi.fn(() => null),
}));

vi.mock("@/lib/finance-payments-scope", () => ({
  getFinancePaymentsPageScope: mockGetPageScope,
  toPaymentScope: vi.fn(),
}));
vi.mock("@/lib/request-event-scope", () => ({ eventScopeToken: vi.fn() }));
vi.mock("@/lib/active-event-participants", () => ({ listActiveEventParticipantIds: vi.fn() }));
vi.mock("@/components/admin-scope-unavailable", () => ({ AdminScopeUnavailable: mockScopeUnavailable }));

vi.mock("@playa-os/portal-data/billing/refund-ledger", () => ({
  buildRefundablePaymentOptions: vi.fn().mockReturnValue([]),
}));

vi.mock("next/navigation", () => ({ redirect: mockRedirect }));

const untouchable = new Proxy(
  {},
  {
    get() {
      throw new Error("db should not be touched in gate-only tests");
    },
  },
);
vi.mock("@playa-os/db/client", () => ({ dbAdmin: untouchable }));
vi.mock("@playa-os/db", () => ({ listDuesSummary: vi.fn(() => Promise.reject(new Error("db touched"))) }));
vi.mock("@playa-os/db/schema", () => ({ duesPayments: {}, payments: {}, profiles: {} }));

vi.mock("@playa-os/portal-ui/admin/record-payment-dialog", () => ({ RecordPaymentDialog: () => null }));
vi.mock("@playa-os/portal-ui/admin/record-refund-dialog", () => ({ RecordRefundDialog: () => null }));
vi.mock("@playa-os/portal-ui/admin/void-payment-dialog", () => ({ VoidPaymentDialog: () => null }));
vi.mock("./monarch-export-button", () => ({ MonarchExportButton: () => null }));
vi.mock("./payments-dashboard-wrapper", () => ({ PaymentsDashboardWrapper: () => null }));
vi.mock("./dues-lines-scope", () => ({ duesLinesInScope: vi.fn() }));
vi.mock("./actions", () => ({
  exportForMonarch: vi.fn(),
  recordManualPayment: vi.fn(),
  recordRefund: vi.fn(),
  voidManualPayment: vi.fn(),
}));

const { default: AdminTransactionsPage } = await import("./page");

describe("admin payments page gates", () => {
  beforeEach(() => {
    mockGetPageScope.mockReset();
    mockRedirect.mockClear();
    mockScopeUnavailable.mockClear();
  });

  it("redirects to /admin when the finance gate refuses the caller", async () => {
    mockGetPageScope.mockResolvedValue(null);

    await expect(AdminTransactionsPage()).rejects.toThrow("NEXT_REDIRECT");

    expect(mockRedirect).toHaveBeenCalledWith("/admin");
  });

  it.each([
    ["a year with several events and no selection", { kind: "event_required", year: 2026, candidates: [] }],
    ["no active camp year", { kind: "year_required", reason: "no_active_year" }],
  ])("shows the scope notice, not a merged ledger, for %s", async (_label, scope) => {
    mockGetPageScope.mockResolvedValue({ orgId: "org-1", userId: "user-1", scope });

    const page = await AdminTransactionsPage();

    expect(mockRedirect).not.toHaveBeenCalled();
    // The db Proxy proves no ledger was read; the notice gets the scope and reloads this page.
    const children = (page as { props: { children: Array<{ type: unknown; props: unknown }> } }).props.children;
    const notice = children.find((child) => child?.type === mockScopeUnavailable);
    expect(notice?.props).toEqual({ scope, action: "/admin/payments", feature: "payments" });
  });
});
