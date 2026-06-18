// @vitest-environment jsdom

import type { ButtonHTMLAttributes } from "react";

import type { RefundablePaymentOption } from "@playa-os/portal-data/billing/refund-ledger";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { RecordRefundDialog } from "./record-refund-dialog";

const mockLogError = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: mockLogError,
}));

vi.mock("@playaos/ui-kit", () => ({
  Button: ({
    children,
    variant: _variant,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string }) => <button {...props}>{children}</button>,
}));

const members = [
  { id: "m1", name: "Jane Active", email: "jane@example.com", status: "active" },
  { id: "m2", name: "Bob Approved", email: "bob@example.com", status: "approved" },
];

const refundablePayments: RefundablePaymentOption[] = [
  {
    paymentId: "p1",
    memberId: "m1",
    description: "2099 Base Dues",
    paymentDate: "2099-06-01T00:00:00Z",
    paymentMethod: "card",
    payerName: "Jane Active",
    originalAmount: 100,
    refundedAmount: 0,
    remainingRefundable: 100,
  },
  {
    paymentId: "p2",
    memberId: "m2",
    description: "2099 Base Dues",
    paymentDate: "2099-06-02T00:00:00Z",
    paymentMethod: "card",
    payerName: "Bob Approved",
    originalAmount: 50,
    refundedAmount: 0,
    remainingRefundable: 50,
  },
];

function renderDialog(record = vi.fn().mockResolvedValue({ success: true })) {
  render(<RecordRefundDialog members={members} refundablePayments={refundablePayments} actions={{ record }} />);
  // Open the modal — a closed <dialog> exposes no accessible roles to queries.
  fireEvent.click(screen.getByRole("button", { name: "Record Refund" }));
  return record;
}

const selectMember = (id: string) => fireEvent.change(screen.getByLabelText("Member"), { target: { value: id } });
const selectPayment = (id: string) =>
  fireEvent.change(screen.getByLabelText("Original Payment"), { target: { value: id } });
const setField = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const clickButton = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

describe("RecordRefundDialog", () => {
  // jsdom does not implement <dialog>.showModal()/close(); stub them on the
  // shared prototype so openDialog()/handleSubmit() don't throw. The prototype is
  // shared across test files in the same worker, so track whether each method was
  // an own-property originally and on teardown restore it — or delete the stub if
  // it wasn't there to begin with — to avoid leaking into other files.
  const proto = HTMLDialogElement.prototype;
  const hadShowModal = Object.hasOwn(proto, "showModal");
  const hadClose = Object.hasOwn(proto, "close");
  const originalShowModal = proto.showModal;
  const originalClose = proto.close;

  beforeAll(() => {
    proto.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.open = true;
    });
    proto.close = vi.fn(function (this: HTMLDialogElement) {
      this.open = false;
    });
  });

  afterAll(() => {
    if (hadShowModal) proto.showModal = originalShowModal;
    else Reflect.deleteProperty(proto, "showModal");
    if (hadClose) proto.close = originalClose;
    else Reflect.deleteProperty(proto, "close");
  });

  beforeEach(() => {
    mockLogError.mockClear();
    vi.mocked(proto.close).mockClear();
  });

  it("filters the payment options to the selected member", () => {
    renderDialog();
    selectMember("m1");

    const paymentSelect = screen.getByLabelText("Original Payment");
    const optionValues = within(paymentSelect)
      .getAllByRole("option")
      .map((o) => (o as HTMLOptionElement).value);

    expect(optionValues).toContain("p1");
    expect(optionValues).not.toContain("p2");
  });

  it("blocks Continue and shows an error when the amount exceeds the remaining refundable balance", () => {
    const record = renderDialog();
    selectMember("m1");
    selectPayment("p1");
    setField("Refund Amount", "150");
    setField("Reason", "overpaid");

    clickButton("Continue");

    expect(screen.getByText(/exceeds the remaining refundable balance of \$100\.00/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Confirm Refund" })).toBeNull();
    expect(record).not.toHaveBeenCalled();
  });

  it("keeps Continue disabled until member, payment, amount, and reason are all provided", () => {
    renderDialog();
    selectMember("m1");
    selectPayment("p1");
    setField("Refund Amount", "10");

    // Reason still empty → Continue disabled.
    expect((screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement).disabled).toBe(true);

    setField("Reason", "duplicate");
    expect((screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("records a refund for an active member with revert_status, then closes the dialog", async () => {
    const record = renderDialog();
    selectMember("m1");
    selectPayment("p1");
    setField("Refund Amount", "40");
    setField("Reason", "early departure");
    setField("Notes", "left on Tuesday");

    clickButton("Continue");

    // Active member → the revert-status checkbox is offered and checked by default.
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(true);

    clickButton("Confirm Refund");

    await waitFor(() => expect(record).toHaveBeenCalledTimes(1));
    const formData = record.mock.calls[0][0] as FormData;
    expect(formData.get("member_id")).toBe("m1");
    expect(formData.get("original_payment_id")).toBe("p1");
    expect(formData.get("amount")).toBe("40");
    expect(formData.get("reason")).toBe("early departure");
    expect(formData.get("notes")).toBe("left on Tuesday");
    expect(formData.get("revert_status")).toBe("true");

    await waitFor(() => expect(HTMLDialogElement.prototype.close).toHaveBeenCalled());
  });

  it("omits revert_status for a non-active member and renders no revert checkbox", async () => {
    const record = renderDialog();
    selectMember("m2"); // status "approved", not "active"
    selectPayment("p2");
    setField("Refund Amount", "20");
    setField("Reason", "duplicate");

    clickButton("Continue");
    expect(screen.queryByRole("checkbox")).toBeNull();

    clickButton("Confirm Refund");
    await waitFor(() => expect(record).toHaveBeenCalledTimes(1));
    expect((record.mock.calls[0][0] as FormData).has("revert_status")).toBe(false);
  });

  it("logs thrown action failures and renders a safe error instead of raw exception text", async () => {
    const error = new Error("Failed query: insert into payments (raw db detail)");
    renderDialog(vi.fn().mockRejectedValue(error));

    selectMember("m1");
    selectPayment("p1");
    setField("Refund Amount", "10");
    setField("Reason", "test");
    clickButton("Continue");
    clickButton("Confirm Refund");

    await waitFor(() => expect(screen.getByText("Failed to record refund. Please try again.")).toBeTruthy());
    expect(mockLogError).toHaveBeenCalledWith(error, { action: "recordRefundDialog.record" });
    expect(screen.queryByText(/Failed query/)).toBeNull();
  });

  it("surfaces the server error message when the action returns a failure result", async () => {
    renderDialog(vi.fn().mockResolvedValue({ success: false, error: "Refund exceeds balance" }));

    selectMember("m1");
    selectPayment("p1");
    setField("Refund Amount", "10");
    setField("Reason", "test");
    clickButton("Continue");
    clickButton("Confirm Refund");

    await waitFor(() => expect(screen.getByText("Refund exceeds balance")).toBeTruthy());
  });
});
