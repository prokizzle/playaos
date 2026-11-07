// @vitest-environment jsdom

import type { ButtonHTMLAttributes } from "react";

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { RecordPaymentDialog } from "./record-payment-dialog";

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

const members = [{ id: "m1", name: "Jane", email: "jane@example.com", balance: 100 }];

describe("RecordPaymentDialog", () => {
  it("logs thrown action failures and renders a safe error instead of raw exception text", async () => {
    const error = new Error("Failed query: insert into payments (raw db detail)");
    const record = vi.fn().mockRejectedValue(error);

    render(<RecordPaymentDialog members={members} actions={{ record }} />);

    const form = screen.getByLabelText("Amount").closest("form");
    expect(form).not.toBeNull();
    fireEvent.submit(form as HTMLFormElement);

    await waitFor(() => {
      expect(screen.getByText("Failed to record payment. Please try again.")).toBeTruthy();
    });
    expect(mockLogError).toHaveBeenCalledWith(error, { action: "recordPaymentDialog.record" });
    expect(screen.queryByText(/Failed query/)).toBeNull();
  });

  it("lets any member pay, but covers only the recipients", () => {
    const payers = [
      { id: "m1", name: "Jane", email: null, balance: 0 },
      { id: "m2", name: "Kai", email: null, balance: 0 },
      { id: "m3", name: "Lee", email: null, balance: 0 },
    ];
    // Kai is a camp member who is not taking part in the event.
    const recipients = payers.filter((m) => m.id !== "m2");

    render(<RecordPaymentDialog members={payers} recipients={recipients} actions={{ record: vi.fn() }} />);

    const optionsOf = (label: string) =>
      Array.from((screen.getByLabelText(label) as HTMLSelectElement).options)
        .map((o) => o.value)
        .filter(Boolean);
    expect(optionsOf("Member")).toEqual(["m1", "m2", "m3"]);
    expect(optionsOf("Pay on behalf of (optional)")).toEqual(["m1", "m3"]);
  });
});
