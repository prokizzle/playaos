import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { VoidPaymentDialog } from "./void-payment-dialog";

const option = (paymentId: string, description: string) => ({
  paymentId,
  memberId: "member-1",
  description,
  paymentDate: "2041-05-01T12:00:00Z",
  paymentMethod: "check",
  payerName: null,
  originalAmount: 250,
  refundedAmount: 0,
  remainingRefundable: 250,
});

describe("VoidPaymentDialog (playa-0i3qp.11.78)", () => {
  const renderDialog = () =>
    render(
      <VoidPaymentDialog
        members={[{ id: "member-1", name: "Ada", email: null, status: "active" }]}
        voidablePayments={[option("pay-aaaaaa111111", "Base dues"), option("pay-bbbbbb222222", "Base dues")]}
        actions={{ void: vi.fn() }}
      />,
    );

  it("names the dialog by its heading", () => {
    renderDialog();
    const dialog = document.querySelector("dialog");
    expect(dialog?.getAttribute("aria-labelledby")).toBe("void-payment-title");
    expect(document.getElementById("void-payment-title")?.textContent).toBe("Void Manual Payment");
  });

  it("tells apart two payments of the same amount, method and day", () => {
    renderDialog();
    fireEvent.change(screen.getByLabelText("Member"), { target: { value: "member-1" } });
    // The closed native dialog hides its options from the accessibility tree in jsdom.
    const select = screen.getByLabelText("Manual Payment") as HTMLSelectElement;
    const labels = Array.from(select.options)
      .slice(1)
      .map((o) => o.textContent);
    expect(labels).toHaveLength(2);
    expect(new Set(labels).size).toBe(2);
    expect(labels[0]).toContain("#111111");
    expect(labels[1]).toContain("#222222");
  });
});
