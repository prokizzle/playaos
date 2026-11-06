// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PaymentRow } from "./payment-row";

const basePayment = {
  id: "pay-1",
  amount: 250,
  description: "Initial deposit",
  due_date: "2026-06-01",
  paid_date: null,
  status: "pending",
};

const statusColors: Record<string, string> = {
  pending: "badge-warning",
  paid: "badge-success",
};

function submitForm() {
  // EditableRow renders a `<form onSubmit>` (NOT React 19's `<form action>`).
  // Plain submit fires the handler synchronously — no transition wrapping.
  const form = document.querySelector("form");
  if (!form) throw new Error("No form found");
  fireEvent.submit(form);
}

describe("PaymentRow", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("renders display row with payment data + Edit button", () => {
    render(
      <table>
        <tbody>
          <PaymentRow
            payment={basePayment}
            statusColors={statusColors}
            scope="event-a"
            updateAction={vi.fn()}
            markPaidAction={vi.fn()}
          />
        </tbody>
      </table>,
    );
    expect(screen.getByText(basePayment.description!)).toBeInTheDocument();
    expect(screen.getByText("$250")).toBeInTheDocument();
    expect(screen.getByText("2026-06-01")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /edit payment/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /mark paid/i })).toBeInTheDocument();
  });

  it("hides Mark Paid when status is already 'paid'", () => {
    render(
      <table>
        <tbody>
          <PaymentRow
            payment={{ ...basePayment, status: "paid" }}
            statusColors={statusColors}
            scope="event-a"
            updateAction={vi.fn()}
            markPaidAction={vi.fn()}
          />
        </tbody>
      </table>,
    );
    expect(screen.queryByRole("button", { name: /mark paid/i })).not.toBeInTheDocument();
  });

  it("clicking Edit reveals the inline form with Field-wrapped inputs", () => {
    render(
      <table>
        <tbody>
          <PaymentRow
            payment={basePayment}
            statusColors={statusColors}
            scope="event-a"
            updateAction={vi.fn()}
            markPaidAction={vi.fn()}
          />
        </tbody>
      </table>,
    );
    fireEvent.click(screen.getByRole("button", { name: /edit payment/i }));
    expect(screen.getByLabelText(/^description$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^amount \*$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^due date$/i)).toBeInTheDocument();
  });

  it("submitting the inline form invokes updateAction with the payment id appended", async () => {
    const updateAction = vi.fn().mockResolvedValue({ success: true, data: undefined });
    render(
      <table>
        <tbody>
          <PaymentRow
            payment={basePayment}
            statusColors={statusColors}
            scope="event-a"
            updateAction={updateAction}
            markPaidAction={vi.fn()}
          />
        </tbody>
      </table>,
    );
    fireEvent.click(screen.getByRole("button", { name: /edit payment/i }));
    submitForm();

    await waitFor(() => expect(updateAction).toHaveBeenCalledTimes(1));
    const fd = updateAction.mock.calls[0][0] as FormData;
    // `paymentId` is appended client-side by the wrapper, not in the JSX.
    expect(fd.get("paymentId")).toBe("pay-1");
    // The rendered scope token rides along so the action re-authorizes it (ADR-132).
    expect(fd.get("scope")).toBe("event-a");
  });

  it("binds the rendered scope into the Mark Paid form", () => {
    render(
      <table>
        <tbody>
          <PaymentRow
            payment={basePayment}
            statusColors={statusColors}
            scope="event-a"
            updateAction={vi.fn()}
            markPaidAction={vi.fn()}
          />
        </tbody>
      </table>,
    );
    const form = screen.getByRole("button", { name: /mark paid/i }).closest("form");
    if (!form) throw new Error("No Mark Paid form");
    expect(new FormData(form).get("scope")).toBe("event-a");
  });

  it("keeps edit mode open when updateAction returns an error", async () => {
    const updateAction = vi.fn().mockResolvedValue({ success: false, error: "Save failed", code: "UNKNOWN" });
    render(
      <table>
        <tbody>
          <PaymentRow
            payment={basePayment}
            statusColors={statusColors}
            scope="event-a"
            updateAction={updateAction}
            markPaidAction={vi.fn()}
          />
        </tbody>
      </table>,
    );
    fireEvent.click(screen.getByRole("button", { name: /edit payment/i }));
    submitForm();

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Save failed"));
    expect(screen.getByLabelText(/^description$/i)).toBeInTheDocument();
  });

  it("Cancel returns to display mode without invoking updateAction", () => {
    const updateAction = vi.fn();
    render(
      <table>
        <tbody>
          <PaymentRow
            payment={basePayment}
            statusColors={statusColors}
            scope="event-a"
            updateAction={updateAction}
            markPaidAction={vi.fn()}
          />
        </tbody>
      </table>,
    );
    fireEvent.click(screen.getByRole("button", { name: /edit payment/i }));
    expect(screen.getByLabelText(/^description$/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^cancel$/i }));
    expect(screen.queryByLabelText(/^description$/i)).not.toBeInTheDocument();
    expect(updateAction).not.toHaveBeenCalled();
  });
});
