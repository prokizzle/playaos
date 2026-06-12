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
});
