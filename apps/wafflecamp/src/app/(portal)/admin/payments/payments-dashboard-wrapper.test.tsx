import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { PaymentTransaction } from "@/hooks/use-realtime-payments";
import { useRealtimePayments } from "@/hooks/use-realtime-payments";
import type { TypeBreakdownItem } from "@/lib/payments/utils";

import { PaymentsDashboardWrapper } from "./payments-dashboard-wrapper";

vi.mock("@/components/admin/transactions-table", () => ({
  TransactionsTable: ({ transactions }: { transactions: PaymentTransaction[] }) => (
    <div data-testid="transactions-table">Transactions Count: {transactions.length}</div>
  ),
}));

vi.mock("@/hooks/use-realtime-payments", () => ({
  useRealtimePayments: vi.fn().mockImplementation(({ initialTransactions }) => ({
    transactions: initialTransactions,
    stats: {
      totalCollected: 1500,
      transactionCount: 2,
      uniqueMembers: 2,
    },
  })),
}));

const mockTransactions: PaymentTransaction[] = [
  {
    id: "tx-1",
    userId: "user-1",
    date: "2026-01-01",
    memberName: "Alice",
    memberEmail: "alice@example.com",
    description: "Base Dues",
    duesType: "base_dues",
    amount: 1000,
    paymentMethod: "givebutter",
    status: "succeeded",
  },
  {
    id: "tx-2",
    userId: "user-2",
    date: "2026-01-02",
    memberName: "Bob",
    memberEmail: "bob@example.com",
    description: "Donation",
    duesType: "donation",
    amount: 500,
    paymentMethod: "stripe",
    status: "succeeded",
  },
];

const mockBreakdown: TypeBreakdownItem[] = [
  {
    duesType: "base_dues",
    type: "Base Dues",
    count: 1,
    total: 1000,
  },
  {
    duesType: "donation",
    type: "Donation",
    count: 1,
    total: 500,
  },
];

describe("PaymentsDashboardWrapper", () => {
  it("renders summary cards correctly", () => {
    render(
      <PaymentsDashboardWrapper initialTransactions={mockTransactions} typeBreakdown={mockBreakdown} year={2026} />,
    );

    expect(screen.getByText("Total Collected")).toBeDefined();
    expect(screen.getByText("$1,500")).toBeDefined();

    expect(screen.getByText("Transactions")).toBeDefined();
    // Two elements might contain '2' (transactions and unique members), get all text content
    const elementsWithTwo = screen.getAllByText("2");
    expect(elementsWithTwo.length).toBeGreaterThanOrEqual(2);

    expect(screen.getByText("Unique Members")).toBeDefined();
    expect(screen.getByText("Avg per Member")).toBeDefined();
    expect(screen.getByText("$750")).toBeDefined();
  });

  it("renders revenue by type correctly", () => {
    render(
      <PaymentsDashboardWrapper initialTransactions={mockTransactions} typeBreakdown={mockBreakdown} year={2026} />,
    );

    expect(screen.getByText("Base Dues")).toBeDefined();
    expect(screen.getByText("$1,000")).toBeDefined();

    expect(screen.getByText("Donation")).toBeDefined();
    expect(screen.getByText("$500")).toBeDefined();
  });

  it("renders the transactions table", () => {
    render(
      <PaymentsDashboardWrapper initialTransactions={mockTransactions} typeBreakdown={mockBreakdown} year={2026} />,
    );

    expect(screen.getByTestId("transactions-table")).toBeDefined();
    expect(screen.getByText("Transactions Count: 2")).toBeDefined();
  });

  it("shows $0 for avg per member when uniqueMembers is zero", () => {
    vi.mocked(useRealtimePayments).mockReturnValueOnce({
      transactions: [],
      stats: { totalCollected: 0, transactionCount: 0, uniqueMembers: 0 },
    });

    render(<PaymentsDashboardWrapper initialTransactions={[]} typeBreakdown={mockBreakdown} year={2026} />);

    // All stats show $0 when transactions are empty and uniqueMembers is 0
    expect(screen.getAllByText("$0").length).toBeGreaterThanOrEqual(2);
  });
});
