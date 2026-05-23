import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockHasAdminRole,
  mockRequireAdminContext,
  mockGetActiveYear,
  mockGetPlanningYear,
  mockSelect,
  mockRecordRefundDialog,
} = vi.hoisted(() => ({
  mockHasAdminRole: vi.fn(),
  mockRequireAdminContext: vi.fn(),
  mockGetActiveYear: vi.fn(),
  mockGetPlanningYear: vi.fn(),
  mockSelect: vi.fn(),
  mockRecordRefundDialog: vi.fn(() => <div data-testid="record-refund-dialog" />),
}));

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/auth/roles", () => ({ hasAdminRole: mockHasAdminRole }));
vi.mock("@/lib/auth/clerk", () => ({ requireAdminContext: mockRequireAdminContext }));
vi.mock("@/lib/queries/active-year", () => ({
  getActiveYear: mockGetActiveYear,
  getPlanningYear: mockGetPlanningYear,
}));
vi.mock("@/lib/drizzle", () => ({ db: { select: mockSelect } }));
vi.mock("@playa-os/portal-ui/admin/record-refund-dialog", () => ({
  RecordRefundDialog: mockRecordRefundDialog,
}));
vi.mock("@playa-os/portal-ui/admin/record-payment-dialog", () => ({
  RecordPaymentDialog: () => <div data-testid="record-payment-dialog" />,
}));
vi.mock("./monarch-export-button", () => ({
  MonarchExportButton: () => <div data-testid="monarch-export-button" />,
}));
vi.mock("./payments-dashboard-wrapper", () => ({
  PaymentsDashboardWrapper: () => <div data-testid="payments-dashboard-wrapper" />,
}));
vi.mock("./actions", () => ({
  exportForMonarch: vi.fn(),
  recordManualPayment: vi.fn(),
  recordRefund: vi.fn(),
}));

const { default: AdminTransactionsPage } = await import("./page");

function makeQuery(result: unknown[], terminal: "orderBy" | "where" = "orderBy") {
  const query = {
    from: vi.fn(),
    leftJoin: vi.fn(),
    innerJoin: vi.fn(),
    where: vi.fn(),
    orderBy: vi.fn(),
  };
  query.from.mockReturnValue(query);
  query.leftJoin.mockReturnValue(query);
  query.innerJoin.mockReturnValue(query);
  query.where.mockReturnValue(terminal === "where" ? Promise.resolve(result) : query);
  query.orderBy.mockResolvedValue(result);
  return query;
}

describe("AdminTransactionsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelect.mockReset();
    mockHasAdminRole.mockResolvedValue(true);
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
    mockGetActiveYear.mockResolvedValue({ year: 2026 });
    mockGetPlanningYear.mockResolvedValue(null);
  });

  it("skips refund member loading and dialog rendering when no payments are refundable", async () => {
    mockSelect
      .mockReturnValueOnce(makeQuery([])) // transactions
      .mockReturnValueOnce(makeQuery([], "where")) // summary
      .mockReturnValueOnce(makeQuery([{ id: "member-1", name: "Active Member", email: "a@example.com" }])) // payment members
      .mockReturnValueOnce(makeQuery([], "where")); // refund ledger rows

    render(await AdminTransactionsPage());

    expect(screen.getByTestId("record-payment-dialog")).toBeInTheDocument();
    expect(mockRecordRefundDialog).not.toHaveBeenCalled();
    expect(mockSelect).toHaveBeenCalledTimes(4);
  });

  it("loads refund members and renders the refund dialog when payments are refundable", async () => {
    mockSelect
      .mockReturnValueOnce(makeQuery([])) // transactions
      .mockReturnValueOnce(makeQuery([], "where")) // summary
      .mockReturnValueOnce(makeQuery([{ id: "member-1", name: "Active Member", email: "a@example.com" }])) // payment members
      .mockReturnValueOnce(
        makeQuery(
          [
            {
              paymentId: "payment-1",
              memberId: "member-2",
              description: "Base dues",
              total: "100.00",
              paymentDate: "2026-01-01T00:00:00.000Z",
              paymentMethod: "card",
              paymentStatus: "succeeded",
              rawWebhookData: {},
              payerName: "Payer",
            },
          ],
          "where",
        ),
      )
      // Profile query is now bounded SQL-side via inArray(profiles.id,
      // refundableMemberIds); mock only returns rows the SQL would actually
      // pull — member-2 (only memberId in refundablePayments).
      .mockReturnValueOnce(
        makeQuery([{ id: "member-2", name: "Inactive Member", email: "i@example.com", status: "inactive" }]),
      );

    render(await AdminTransactionsPage());

    expect(screen.getByTestId("record-refund-dialog")).toBeInTheDocument();
    expect(mockRecordRefundDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        members: [{ id: "member-2", name: "Inactive Member", email: "i@example.com", status: "inactive" }],
        refundablePayments: [
          expect.objectContaining({
            paymentId: "payment-1",
            memberId: "member-2",
            remainingRefundable: 100,
          }),
        ],
      }),
      undefined,
    );
    expect(mockSelect).toHaveBeenCalledTimes(5);
  });
});
