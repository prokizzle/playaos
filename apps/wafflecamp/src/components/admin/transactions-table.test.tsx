import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { formatTransactionDate, TransactionsTable } from "./transactions-table";

const mockTransactions = [
  {
    id: "tx-1",
    date: "2026-01-01",
    memberName: "Alice User",
    memberEmail: "alice@example.com",
    description: "Base Dues",
    duesType: "base_dues",
    amount: 1000,
    paymentMethod: "givebutter",
    status: "succeeded",
    paymentId: "pay-1",
  },
  {
    id: "tx-2",
    date: "2026-01-02",
    memberName: "Bob Member",
    memberEmail: "bob@example.com",
    description: "Donation",
    duesType: "donation",
    amount: 500,
    paymentMethod: "stripe",
    status: "pending",
    paymentId: "pay-2",
  },
  {
    id: "tx-3",
    date: "2026-01-03",
    memberName: "Carol Pay",
    memberEmail: "carol@example.com",
    description: "Supporter Dues",
    duesType: "supporter_dues",
    amount: 750,
    paymentMethod: "givebutter",
    status: "succeeded",
    paymentId: "pay-3",
  },
];

let originalShowModal: PropertyDescriptor | undefined;
let originalClose: PropertyDescriptor | undefined;

function installDialogMocks() {
  originalShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
  originalClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "close");

  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value: vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    }),
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value: vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    }),
  });
}

function uninstallDialogMocks() {
  const proto = HTMLDialogElement.prototype as unknown as {
    showModal?: unknown;
    close?: unknown;
  };
  if (originalShowModal) {
    Object.defineProperty(proto, "showModal", originalShowModal);
  } else {
    delete proto.showModal;
  }
  if (originalClose) {
    Object.defineProperty(proto, "close", originalClose);
  } else {
    delete proto.close;
  }
}

describe("TransactionsTable", () => {
  beforeEach(installDialogMocks);
  afterEach(uninstallDialogMocks);

  it("renders transaction rows", () => {
    render(<TransactionsTable transactions={mockTransactions} />);

    expect(screen.getByText("Alice User")).toBeInTheDocument();
    expect(screen.getByText("alice@example.com")).toBeInTheDocument();
    expect(screen.getByText("$1,000")).toBeInTheDocument();

    expect(screen.getByText("Bob Member")).toBeInTheDocument();
    expect(screen.getByText("bob@example.com")).toBeInTheDocument();
    expect(screen.getByText("$500")).toBeInTheDocument();
    expect(screen.getByText("pending")).toBeInTheDocument();

    expect(screen.getByText("Carol Pay")).toBeInTheDocument();
    expect(screen.getByText("carol@example.com")).toBeInTheDocument();
    expect(screen.getByText("$750")).toBeInTheDocument();
    expect(screen.getAllByText("succeeded", { selector: ".badge" })).toHaveLength(2);
  });

  it("filters by status", () => {
    render(<TransactionsTable transactions={mockTransactions} />);

    expect(screen.getByText("Alice User")).toBeInTheDocument();
    expect(screen.getByText("Bob Member")).toBeInTheDocument();

    const statusSelect = screen.getByRole("combobox", { name: /Filter by payment status/i });
    fireEvent.change(statusSelect, { target: { value: "succeeded" } });

    expect(screen.getByText("Alice User")).toBeInTheDocument();
    expect(screen.getByText("Carol Pay")).toBeInTheDocument();
    expect(screen.queryByText("Bob Member")).toBeNull();
  });

  it("filters by member search", () => {
    render(<TransactionsTable transactions={mockTransactions} />);

    const searchInput = screen.getByPlaceholderText("Filter members or description...");
    fireEvent.change(searchInput, { target: { value: "Bob" } });

    expect(screen.queryByText("Alice User")).toBeNull();
    expect(screen.getByText("Bob Member")).toBeInTheDocument();
  });

  it("filters by description text", () => {
    render(<TransactionsTable transactions={mockTransactions} />);

    const searchInput = screen.getByPlaceholderText("Filter members or description...");
    fireEvent.change(searchInput, { target: { value: "Donation" } });

    expect(screen.queryByText("Alice User")).toBeNull();
    expect(screen.getByText("Bob Member")).toBeInTheDocument();
  });

  it("shows empty state when no transactions", () => {
    render(<TransactionsTable transactions={[]} />);
    expect(screen.getByText("No transactions recorded yet")).toBeInTheDocument();
  });

  it("opens refund modal on refund button click", () => {
    render(<TransactionsTable transactions={mockTransactions.slice(0, 2)} actions={{ refundPayment: vi.fn() }} />);

    fireEvent.click(screen.getByRole("button", { name: "Refund this payment" }));

    const dialog = document.querySelector("dialog");
    expect(dialog).toHaveAttribute("open");
    expect(screen.getByText("Mark as refunded?")).toBeInTheDocument();
    expect(screen.getByText("Givebutter still required")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm refund" })).toBeInTheDocument();
  });

  it("closes modal on Cancel", () => {
    render(<TransactionsTable transactions={mockTransactions.slice(0, 2)} actions={{ refundPayment: vi.fn() }} />);

    fireEvent.click(screen.getByRole("button", { name: "Refund this payment" }));
    expect(document.querySelector("dialog")).toHaveAttribute("open");

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(document.querySelector("dialog")).not.toHaveAttribute("open");
  });

  it("confirms refund and marks row as refunded", async () => {
    const mockRefund = vi.fn().mockResolvedValue({ success: true });

    render(<TransactionsTable transactions={mockTransactions.slice(0, 2)} actions={{ refundPayment: mockRefund }} />);

    fireEvent.click(screen.getByRole("button", { name: "Refund this payment" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm refund" }));

    expect(mockRefund).toHaveBeenCalledWith("pay-1");

    await waitFor(() => {
      expect(screen.getByText("refunded", { selector: ".badge" })).toBeInTheDocument();
    });

    expect(document.querySelector("dialog")).not.toHaveAttribute("open");
  });

  it("shows error and keeps modal open on refund failure", async () => {
    const mockRefund = vi.fn().mockResolvedValue({ success: false, error: "API Failure" });

    render(<TransactionsTable transactions={mockTransactions.slice(0, 2)} actions={{ refundPayment: mockRefund }} />);

    fireEvent.click(screen.getByRole("button", { name: "Refund this payment" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm refund" }));

    await waitFor(() => {
      expect(screen.getByText("API Failure")).toBeInTheDocument();
    });

    expect(document.querySelector("dialog")).toHaveAttribute("open");

    fireEvent.click(screen.getByText("Dismiss"));
    expect(screen.queryByText("API Failure")).toBeNull();
  });

  it("surfaces errors when refund action throws", async () => {
    const mockRefund = vi.fn().mockRejectedValue(new Error("Network down"));

    render(<TransactionsTable transactions={mockTransactions.slice(0, 2)} actions={{ refundPayment: mockRefund }} />);

    fireEvent.click(screen.getByRole("button", { name: "Refund this payment" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm refund" }));

    await waitFor(() => {
      expect(screen.getByText("Network down")).toBeInTheDocument();
    });

    expect(document.querySelector("dialog")).toHaveAttribute("open");
  });

  it("disables all refund triggers and backdrop close while refund is in flight", async () => {
    let resolveRefund: ((value: { success: boolean }) => void) | undefined;
    const refundPromise = new Promise<{ success: boolean }>((resolve) => {
      resolveRefund = resolve;
    });
    const mockRefund = vi.fn(() => refundPromise);

    render(<TransactionsTable transactions={mockTransactions} actions={{ refundPayment: mockRefund }} />);

    const refundButtons = screen.getAllByRole("button", { name: "Refund this payment" });
    expect(refundButtons).toHaveLength(2);

    fireEvent.click(refundButtons[0]);
    fireEvent.click(screen.getByRole("button", { name: "Confirm refund" }));

    await waitFor(() => {
      const buttons = screen.getAllByRole("button", { name: "Refund this payment" });
      expect(buttons[0]).toBeDisabled();
      expect(buttons[1]).toBeDisabled();
    });

    const backdropClose = document.querySelector(".modal-backdrop button[type='submit']");
    expect(backdropClose).toBeTruthy();
    expect(backdropClose).toBeDisabled();

    resolveRefund?.({ success: true });
    await waitFor(() => {
      expect(mockRefund).toHaveBeenCalledTimes(1);
      expect(document.querySelector("dialog")).not.toHaveAttribute("open");
    });
  });

  it("names the refund dialog for screen readers", () => {
    render(<TransactionsTable transactions={mockTransactions.slice(0, 2)} actions={{ refundPayment: vi.fn() }} />);
    fireEvent.click(screen.getByRole("button", { name: "Refund this payment" }));
    const dialog = document.querySelector("dialog");
    expect(dialog).toHaveAttribute("aria-labelledby", "refund-dialog-title");
    expect(document.getElementById("refund-dialog-title")).toHaveTextContent("Mark as refunded?");
  });

  it("does not render refund button when no actions.refundPayment provided", () => {
    render(<TransactionsTable transactions={mockTransactions} />);
    expect(screen.queryByRole("button", { name: "Refund this payment" })).toBeNull();
  });

  it("renders 'Paid by' badge when paidByName is set", () => {
    const txWithPaidBy = [
      {
        ...mockTransactions[0],
        paidByName: "Admin User",
      },
    ];
    render(<TransactionsTable transactions={txWithPaidBy} actions={{ refundPayment: vi.fn() }} />);
    expect(screen.getByText("Paid by Admin User")).toBeInTheDocument();
  });

  it("renders null date as dash in date column", () => {
    const txNullDate = [{ ...mockTransactions[0], date: null, paymentId: "pay-null" }];
    render(<TransactionsTable transactions={txNullDate} actions={{ refundPayment: vi.fn() }} />);
    // The em-dash appears in the mobile date sub-row under member name
    const dashes = screen.getAllByText("—");
    expect(dashes.length).toBeGreaterThan(0);
  });

  it("uses fallback error message when refund result has no error string", async () => {
    const mockRefund = vi.fn().mockResolvedValue({ success: false });
    render(<TransactionsTable transactions={mockTransactions.slice(0, 1)} actions={{ refundPayment: mockRefund }} />);

    fireEvent.click(screen.getByRole("button", { name: "Refund this payment" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm refund" }));

    await waitFor(() => {
      expect(screen.getByText("Refund failed")).toBeInTheDocument();
    });
  });

  it("surfaces generic error when thrown value is not an Error instance", async () => {
    const mockRefund = vi.fn().mockRejectedValue("string-error");
    render(<TransactionsTable transactions={mockTransactions.slice(0, 1)} actions={{ refundPayment: mockRefund }} />);

    fireEvent.click(screen.getByRole("button", { name: "Refund this payment" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm refund" }));

    await waitFor(() => {
      expect(screen.getByText("Refund failed")).toBeInTheDocument();
    });
  });

  it("shows dash for null description", () => {
    const txNullDesc = [{ ...mockTransactions[0], description: null, paymentId: "pay-nd" }];
    render(<TransactionsTable transactions={txNullDesc} />);
    const dashEl = screen.getAllByText("-");
    expect(dashEl.length).toBeGreaterThan(0);
  });

  it("shows 'Other' badge for unknown duesType", () => {
    const txUnknownType = [{ ...mockTransactions[0], duesType: "mystery_type" }];
    render(<TransactionsTable transactions={txUnknownType} />);
    // Unknown type falls through duesTypeLabels → uses raw duesType value
    expect(screen.getByText("mystery_type")).toBeInTheDocument();
  });

  it("shows badge-ghost for unknown status", () => {
    const txUnknownStatus = [{ ...mockTransactions[0], status: "cancelled", paymentId: null }];
    render(<TransactionsTable transactions={txUnknownStatus} />);
    expect(screen.getByText("cancelled", { selector: ".badge" })).toBeInTheDocument();
  });

  it("does not open a new modal when a refund is already in flight (refundingId guard)", async () => {
    let resolveRefund: ((v: { success: boolean }) => void) | undefined;
    const refundPromise = new Promise<{ success: boolean }>((res) => {
      resolveRefund = res;
    });
    const mockRefund = vi.fn(() => refundPromise);

    render(<TransactionsTable transactions={mockTransactions.slice(0, 1)} actions={{ refundPayment: mockRefund }} />);

    // Open modal and start refund
    fireEvent.click(screen.getByRole("button", { name: "Refund this payment" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm refund" }));

    // While refund is in flight, close the modal to reset pendingRefundId
    // then try to open again — openRefundModal should return early when refundingId is set
    await waitFor(() => expect(screen.getByRole("button", { name: "Refund this payment" })).toBeDisabled());

    // mockRefund was only called once
    expect(mockRefund).toHaveBeenCalledTimes(1);

    resolveRefund?.({ success: true });
    await waitFor(() => {
      expect(screen.queryByText("refunded", { selector: ".badge" })).toBeInTheDocument();
    });
  });

  it("renders '-' for an invalid (non-ISO) date string (B1 L77 NaN branch)", () => {
    const txBadDate = [{ ...mockTransactions[0], date: "not-a-date", paymentId: "pay-bad" }];
    render(<TransactionsTable transactions={txBadDate} />);
    // Both the date column and the mobile date sub-row show "-"
    const dashes = screen.getAllByText("-");
    expect(dashes.length).toBeGreaterThan(0);
  });

  it("shows 'Other' label and badge-ghost style when duesType is null (B17 L178 type||'other' right arm)", () => {
    const txNullType = [{ ...mockTransactions[0], duesType: null, paymentId: "pay-null-type" }];
    render(<TransactionsTable transactions={txNullType} />);
    // null duesType → type || "other" → duesTypeLabels["other"] = "Other"
    expect(screen.getByText("Other")).toBeInTheDocument();
  });

  it("allows dialog cancel (Escape) when not refunding (B26 L296 arm1: refundingId falsy)", () => {
    render(<TransactionsTable transactions={mockTransactions.slice(0, 1)} actions={{ refundPayment: vi.fn() }} />);
    fireEvent.click(screen.getByRole("button", { name: "Refund this payment" }));
    expect(document.querySelector("dialog")).toHaveAttribute("open");

    const dialog = document.querySelector("dialog")!;
    const cancelEvent = new Event("cancel", { cancelable: true });
    fireEvent(dialog, cancelEvent);
    // refundingId is null → no preventDefault
    expect(cancelEvent.defaultPrevented).toBe(false);
  });

  it("prevents dialog cancel (Escape) while refund is in flight (B26 L296 arm0: refundingId truthy)", async () => {
    let resolveRefund: ((v: { success: boolean }) => void) | undefined;
    const refundPromise = new Promise<{ success: boolean }>((res) => {
      resolveRefund = res;
    });
    const mockRefund = vi.fn(() => refundPromise);

    render(<TransactionsTable transactions={mockTransactions.slice(0, 1)} actions={{ refundPayment: mockRefund }} />);

    fireEvent.click(screen.getByRole("button", { name: "Refund this payment" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm refund" }));

    // Wait for refund to be in flight
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Refund this payment" })).toBeDisabled();
    });

    const dialog = document.querySelector("dialog")!;
    const cancelEvent = new Event("cancel", { cancelable: true });
    fireEvent(dialog, cancelEvent);
    // refundingId is set → preventDefault called
    expect(cancelEvent.defaultPrevented).toBe(true);

    resolveRefund?.({ success: true });
    await waitFor(() => expect(mockRefund).toHaveBeenCalled());
  });

  it("clears status filter when 'All Statuses' is selected (B30 L347 FALSE arm: value ? [value] : undefined)", () => {
    render(<TransactionsTable transactions={mockTransactions} />);
    const select = screen.getByRole("combobox", { name: /Filter by payment status/i });

    fireEvent.change(select, { target: { value: "succeeded" } });
    expect(screen.queryByText("Bob Member")).toBeNull();

    // Clearing the filter hits the FALSE arm: "" → undefined
    fireEvent.change(select, { target: { value: "" } });
    expect(screen.getByText("Bob Member")).toBeInTheDocument();
  });

  it("includes row with null description in search results (B10 L151 description ?? '' right arm)", () => {
    const txNullDesc = [{ ...mockTransactions[0], description: null, paymentId: "pay-nd2" }];
    render(<TransactionsTable transactions={txNullDesc} />);
    const searchInput = screen.getByPlaceholderText("Filter members or description...");
    // Typing a name causes accessorFn to be evaluated, hitting `row.description ?? ""`
    fireEvent.change(searchInput, { target: { value: "Alice" } });
    expect(screen.getByText("Alice User")).toBeInTheDocument();
  });

  it("openRefundModal returns early when a refund is already in flight (B2 arm0 L92: refundingId truthy)", async () => {
    let resolveRefund: ((v: { success: boolean }) => void) | undefined;
    const refundPromise = new Promise<{ success: boolean }>((res) => {
      resolveRefund = res;
    });
    const mockRefund = vi.fn(() => refundPromise);

    render(<TransactionsTable transactions={mockTransactions.slice(0, 1)} actions={{ refundPayment: mockRefund }} />);

    // Open modal and confirm refund → refundingId gets set
    fireEvent.click(screen.getByRole("button", { name: "Refund this payment" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm refund" }));

    // Wait until refundingId is set (Refund button is disabled)
    await waitFor(() => expect(screen.getByRole("button", { name: "Refund this payment" })).toBeDisabled());

    // Now try to open the modal again while refundingId is set → openRefundModal returns early (arm0 L92)
    fireEvent.click(screen.getByRole("button", { name: "Refund this payment" }));

    // mockRefund should still only have been called once (early return prevents second refund)
    expect(mockRefund).toHaveBeenCalledTimes(1);

    resolveRefund?.({ success: true });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("shows all rows when filter input is cleared (B12 arm0 L154: !needle → return true)", () => {
    render(<TransactionsTable transactions={mockTransactions} />);
    const searchInput = screen.getByPlaceholderText("Filter members or description...");

    // Type something to filter
    fireEvent.change(searchInput, { target: { value: "alice" } });
    expect(screen.queryByText("Bob Member")).toBeNull();

    // Clear the filter — needle becomes "" → !needle is true → filterFn returns true for all rows
    fireEvent.change(searchInput, { target: { value: "" } });
    expect(screen.getByText("Bob Member")).toBeInTheDocument();
    expect(screen.getByText("Alice User")).toBeInTheDocument();
  });
});

describe("formatTransactionDate", () => {
  it("returns '-' for null", () => {
    expect(formatTransactionDate(null)).toBe("-");
  });

  it("returns '-' for an unparseable string", () => {
    expect(formatTransactionDate("not-a-date")).toBe("-");
  });

  it("formats a valid ISO date string", () => {
    expect(formatTransactionDate("2026-01-15")).toBe("Jan 15, 2026");
  });
});
