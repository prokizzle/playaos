import type { MemberDuesSummaryData } from "@playaos/ui";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { MemberDuesSummary } from "./member-dues-summary";

afterEach(cleanup);
const data: MemberDuesSummaryData = {
  year: 2026,
  totalPaid: 100,
  items: [
    {
      id: "base",
      label: "Camp dues",
      status: "partial",
      amountOwed: 300,
      amountPaid: 100,
      balance: 200,
      href: "/pay",
      actionLabel: "Pay balance",
    },
  ],
  history: [
    { id: "p1", amount: 100, paymentMethod: "bank_transfer", paymentStatus: "pending", paymentDate: "2026-07-01" },
  ],
};
it("shows itemized balances and recorded history without claiming a pending payment completed", () => {
  render(<MemberDuesSummary data={data} formatDate={() => "July 1"} />);
  expect(screen.getByText("Partially paid")).toBeTruthy();
  expect(screen.getByText("$300.00")).toBeTruthy();
  expect(screen.getByText("$200.00")).toBeTruthy();
  expect(screen.getByText("bank transfer")).toBeTruthy();
  expect(screen.getByText("pending")).toBeTruthy();
  expect(screen.queryByText("completed")).toBeNull();
  expect(screen.getByRole("link", { name: "Pay balance" }).getAttribute("href")).toBe("/pay");
});
it.each(["paid", "pending", "unknown"] as const)("does not offer a duplicate checkout for %s state", (status) => {
  render(<MemberDuesSummary data={{ ...data, items: [{ ...data.items[0], status }] }} />);
  expect(screen.queryByRole("link")).toBeNull();
});
it("distinguishes unavailable data from a successful empty history", () => {
  const { rerender } = render(<MemberDuesSummary data={null} />);
  expect(screen.getByRole("status").textContent).toContain("unavailable");
  expect(screen.queryByText("$0.00")).toBeNull();
  rerender(<MemberDuesSummary data={{ year: 2026, totalPaid: 0, items: [], history: [] }} />);
  expect(screen.getByText("$0.00")).toBeTruthy();
  expect(screen.getByText("No payments recorded yet.")).toBeTruthy();
});
it("keeps unknown monetary values and payment statuses unavailable", () => {
  render(
    <MemberDuesSummary
      data={{
        ...data,
        totalPaid: null,
        items: [{ ...data.items[0], balance: null }],
        history: [{ ...data.history[0], paymentStatus: null, paymentDate: null }],
      }}
    />,
  );
  expect(screen.getAllByText("Unavailable").length).toBe(2);
  expect(screen.getByText("Status unavailable")).toBeTruthy();
  expect(screen.getByText("Unknown date")).toBeTruthy();
});
it("preserves host-provided scholarship discounts without deriving a new balance", () => {
  render(
    <MemberDuesSummary
      data={{ ...data, items: [{ ...data.items[0], label: "Discounted camp dues", amountOwed: 200, balance: 100 }] }}
      footer={<p role="note">Scholarship discount applied by the camp.</p>}
    />,
  );
  expect(screen.getByRole("note").textContent).toContain("Scholarship discount applied");
  expect(screen.getByText("$200.00")).toBeTruthy();
  expect(screen.queryByText("$300.00")).toBeNull();
  expect(screen.getByText("Partially paid")).toBeTruthy();
});
