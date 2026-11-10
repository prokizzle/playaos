import type { ComponentProps } from "react";

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { MemberPayment, UnmatchedRefund } from "@/app/(portal)/admin/payments/actions";

import { LinkRefundDialog } from "./link-refund-dialog";

const refund: UnmatchedRefund = {
  id: "refund-1",
  amount: 42,
  method: "card",
  reason: "requested_by_customer",
  refunded_at: "2026-05-11T03:00:00.000Z",
  givebutter_refund_id: 123,
};

type DialogActions = ComponentProps<typeof LinkRefundDialog>["actions"];

const actions = {
  getMemberPayments: vi.fn<DialogActions["getMemberPayments"]>(async () => []),
  linkRefundToPayment: vi.fn<DialogActions["linkRefundToPayment"]>(async () => ({ success: true, data: undefined })),
};

const members = [
  { id: "member-1", name: "Ada Lovelace", email: "ada@example.com" },
  { id: "member-2", name: "Grace Hopper", email: "grace@example.com" },
];

const payment: MemberPayment = {
  id: "payment-1",
  amount: 500,
  payment_status: "succeeded",
  payment_date: "2026-02-01T12:00:00.000Z",
  payment_method: "card",
};

const showModal = vi.fn();
const close = vi.fn();

const originalShowModal = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;

describe("LinkRefundDialog", () => {
  beforeEach(() => {
    showModal.mockReset();
    close.mockReset();
    actions.getMemberPayments.mockClear();
    actions.linkRefundToPayment.mockClear();
    HTMLDialogElement.prototype.showModal = function showModalMock() {
      this.setAttribute("open", "");
      showModal();
    };
    HTMLDialogElement.prototype.close = function closeMock() {
      this.removeAttribute("open");
      close();
    };
  });

  afterEach(() => {
    HTMLDialogElement.prototype.showModal = originalShowModal;
    HTMLDialogElement.prototype.close = originalClose;
    vi.restoreAllMocks();
  });

  it("opens from the link button and exposes an accessible header close control", { timeout: 15_000 }, () => {
    render(<LinkRefundDialog refund={refund} members={[]} actions={actions} onLinked={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Link" }));
    expect(showModal).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("searches members, loads payments, and links the selected payment", async () => {
    const onLinked = vi.fn();
    actions.getMemberPayments.mockResolvedValueOnce([payment]);

    render(<LinkRefundDialog refund={refund} members={members} actions={actions} onLinked={onLinked} />);

    fireEvent.click(screen.getByRole("button", { name: "Link" }));
    fireEvent.change(screen.getByLabelText("Search member"), { target: { value: "Ada" } });
    fireEvent.click(screen.getByRole("button", { name: /Ada Lovelace/ }));

    await waitFor(() => expect(actions.getMemberPayments).toHaveBeenCalledWith("member-1"));

    fireEvent.click(await screen.findByRole("radio"));
    fireEvent.click(screen.getByRole("button", { name: /Link & mark refunded/ }));

    await waitFor(() => expect(actions.linkRefundToPayment).toHaveBeenCalledWith("refund-1", "payment-1"));
    await waitFor(() => expect(onLinked).toHaveBeenCalledTimes(1));
    expect(close).toHaveBeenCalled();
  });

  it("shows an empty state when the selected member has no succeeded payments", async () => {
    actions.getMemberPayments.mockResolvedValueOnce([]);

    render(<LinkRefundDialog refund={refund} members={members} actions={actions} onLinked={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Link" }));
    fireEvent.change(screen.getByLabelText("Search member"), { target: { value: "Grace" } });
    fireEvent.click(screen.getByRole("button", { name: /Grace Hopper/ }));

    expect(await screen.findByText("No succeeded payments found for this member.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Link & mark refunded/ })).toBeDisabled();
  });

  it("shows payment load errors and can recover after selecting another member", async () => {
    actions.getMemberPayments.mockRejectedValueOnce(new Error("Payment lookup failed"));
    actions.getMemberPayments.mockResolvedValueOnce([payment]);

    render(<LinkRefundDialog refund={refund} members={members} actions={actions} onLinked={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Link" }));
    fireEvent.change(screen.getByLabelText("Search member"), { target: { value: "Ada" } });
    fireEvent.click(screen.getByRole("button", { name: /Ada Lovelace/ }));

    expect(await screen.findByText("Payment lookup failed")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search member"), { target: { value: "Grace" } });
    fireEvent.click(screen.getByRole("button", { name: /Grace Hopper/ }));

    await waitFor(() => expect(actions.getMemberPayments).toHaveBeenCalledWith("member-2"));
    expect(await screen.findByRole("radio")).toBeInTheDocument();
    expect(screen.queryByText("Payment lookup failed")).toBeNull();
  });

  it("keeps the dialog open and shows action errors when linking fails", async () => {
    actions.getMemberPayments.mockResolvedValueOnce([payment]);
    actions.linkRefundToPayment.mockResolvedValueOnce({
      success: false as const,
      error: "Refund already linked",
      code: "CONFLICT" as const,
    });

    render(<LinkRefundDialog refund={refund} members={members} actions={actions} onLinked={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Link" }));
    fireEvent.change(screen.getByLabelText("Search member"), { target: { value: "Ada" } });
    fireEvent.click(screen.getByRole("button", { name: /Ada Lovelace/ }));
    fireEvent.click(await screen.findByRole("radio"));
    fireEvent.click(screen.getByRole("button", { name: /Link & mark refunded/ }));

    expect(await screen.findByText("Refund already linked")).toBeInTheDocument();
    expect(close).not.toHaveBeenCalled();
  });
});
