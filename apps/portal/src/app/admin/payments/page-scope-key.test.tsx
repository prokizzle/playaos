import { beforeEach, describe, expect, it, vi } from "vitest";

/** Scope-keyed form boundary (context/knowledge/patterns/scope-keyed-form-boundary.md). */
const h = vi.hoisted(() => {
  const select = vi.fn(() => {
    const chain: Record<string, unknown> = {};
    for (const method of ["from", "leftJoin", "innerJoin", "where", "orderBy"]) chain[method] = () => chain;
    // biome-ignore lint/suspicious/noThenProperty: thenable Drizzle chain mock
    chain.then = (resolve: (rows: unknown[]) => unknown) => Promise.resolve([]).then(resolve);
    return chain;
  });
  return { select, getPageScope: vi.fn() };
});

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/finance-payments-scope", () => ({
  getFinancePaymentsPageScope: h.getPageScope,
  toPaymentScope: (scope: { year: number; event: { id: string } }) => ({ year: scope.year, eventId: scope.event.id }),
}));
vi.mock("@/lib/active-event-participants", () => ({ listActiveEventParticipantIds: vi.fn(async () => []) }));
vi.mock("@/components/admin-scope-unavailable", () => ({ AdminScopeUnavailable: () => null }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: h.select } }));
vi.mock("@playa-os/db", () => ({ listDuesSummary: vi.fn(async () => []) }));
vi.mock("@playa-os/portal-data/billing/refund-ledger", () => ({ buildRefundablePaymentOptions: vi.fn(() => []) }));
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

const EVENT_A = "0b7c6a8e-1f2d-4c3b-9a8e-7d6c5b4a3f21";
const EVENT_B = "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a";

describe("admin payments page scope key", () => {
  beforeEach(() => {
    h.getPageScope.mockReset();
  });

  it("remounts the payment and refund dialogs when the scope changes, so no draft from event A reaches event B", async () => {
    const keyFor = async (eventId: string) => {
      const scope = { kind: "event", year: 2026, event: { id: eventId, status: "published", name: eventId } };
      h.getPageScope.mockResolvedValue({ orgId: "org-1", userId: "u-1", scope });
      return ((await AdminTransactionsPage()) as { key: string | null }).key;
    };

    const keyA = await keyFor(EVENT_A);
    const keyB = await keyFor(EVENT_B);

    expect(keyA).toBeTruthy();
    expect(keyB).toBeTruthy();
    expect(keyB).not.toBe(keyA);
  });
});
