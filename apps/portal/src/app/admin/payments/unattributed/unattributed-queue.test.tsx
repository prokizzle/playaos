// @vitest-environment jsdom

import type { UnattributedPayment } from "@playa-os/portal-data/payments/unattributed-queue";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { UnattributedQueue, type UnattributedQueueActions } from "./unattributed-queue";

const row: UnattributedPayment = {
  markerKey: "event-attribution:payment-1",
  prefix: "event-attribution",
  reason: "campaign_unmapped",
  firstSeenAt: "2041-08-13T12:00:00.000Z",
  lastSeenAt: "2041-08-14T12:00:00.000Z",
  paymentId: "payment-1",
  amount: "250.00",
  paymentDate: "2041-08-13T12:00:00.000Z",
  paymentStatus: "succeeded",
  payerName: "Pat Payer",
  payerEmail: "pat@example.com",
  memberName: "Pat Payer",
  memberEmail: "pat@example.com",
};

function actions(overrides: Partial<UnattributedQueueActions> = {}): UnattributedQueueActions {
  return {
    dismiss: vi.fn(async () => ({ success: true as const, data: { dismissed: true } })),
    rerun: vi.fn(async () => ({ success: true as const, data: { kind: "attributed" as const } })),
    ...overrides,
  };
}

describe("UnattributedQueue (playa-0i3qp.11.69)", () => {
  afterEach(cleanup);

  it("says the queue is empty when nothing is unattributed", () => {
    render(<UnattributedQueue rows={[]} actions={actions()} />);
    expect(screen.getByText(/No unattributed payments/)).toBeTruthy();
    // A dismissed payment also leaves the queue uncredited, so the empty state claims nothing.
    expect(screen.queryByText(/credited/)).toBeNull();
  });

  it("shows the payment, payer and source", () => {
    render(<UnattributedQueue rows={[row]} actions={actions()} />);
    expect(screen.getByText("$250.00")).toBeTruthy();
    expect(screen.getByText("Pat Payer")).toBeTruthy();
    expect(screen.getByText("Givebutter campaign")).toBeTruthy();
    expect(screen.getByText("campaign_unmapped")).toBeTruthy();
  });

  it("labels the member a payment is recorded for apart from its payer", () => {
    render(<UnattributedQueue rows={[{ ...row, memberName: "Alex Attendee" }]} actions={actions()} />);
    expect(screen.getByText("Pat Payer")).toBeTruthy();
    expect(screen.getByText("Recorded for Alex Attendee")).toBeTruthy();
  });

  it("gives each marker of one payment its own dismiss note field", () => {
    const ticket = { ...row, markerKey: "ticket-activation:payment-1", prefix: "ticket-activation" as const };
    render(<UnattributedQueue rows={[row, ticket]} actions={actions()} />);

    for (const button of screen.getAllByRole("button", { name: "Dismiss" })) fireEvent.click(button);

    const notes = screen.getAllByLabelText("Note (optional)");
    expect(notes).toHaveLength(2);
    expect(new Set(notes.map((note) => note.id)).size).toBe(2);
  });

  it("re-runs the row's marker and reports a refusal in words", async () => {
    const queue = actions({
      rerun: vi.fn(async () => ({
        success: true as const,
        data: { kind: "refused" as const, reason: "missing_webhook_data" as const },
      })),
    });
    render(<UnattributedQueue rows={[row]} actions={queue} />);

    fireEvent.click(screen.getByRole("button", { name: "Re-run" }));

    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/No stored webhook data/));
    expect(queue.rerun).toHaveBeenCalledWith({ markerKey: row.markerKey });
  });

  it("dismisses with the typed note after confirming", async () => {
    const queue = actions();
    render(<UnattributedQueue rows={[row]} actions={queue} />);

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    fireEvent.change(screen.getByLabelText("Note (optional)"), { target: { value: "duplicate" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm dismiss" }));

    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Dismissed."));
    expect(queue.dismiss).toHaveBeenCalledWith({ markerKey: row.markerKey, note: "duplicate" });
  });
});
