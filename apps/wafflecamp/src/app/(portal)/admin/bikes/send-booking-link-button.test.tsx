import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ok } from "@/lib/errors/result";

import { SendBookingLinkButton } from "./send-booking-link-button";

describe("SendBookingLinkButton", () => {
  it("sends the booking link for the member and shows a sent state", async () => {
    const sendBikeBookingLink = vi.fn().mockResolvedValue(ok({ sent: true as const }));
    render(
      <SendBookingLinkButton member={{ userId: "u1", email: "cat@example.com" }} actions={{ sendBikeBookingLink }} />,
    );

    fireEvent.click(screen.getByRole("button", { name: /send booking link/i }));

    await waitFor(() => expect(sendBikeBookingLink).toHaveBeenCalledWith("u1"));
    expect(await screen.findByRole("button", { name: /link sent/i })).toBeDisabled();
  });

  it("surfaces an error and stays sendable when the action fails", async () => {
    const sendBikeBookingLink = vi.fn().mockResolvedValue({ success: false, error: "Email bounced", code: "UNKNOWN" });
    render(
      <SendBookingLinkButton member={{ userId: "u1", email: "cat@example.com" }} actions={{ sendBikeBookingLink }} />,
    );

    fireEvent.click(screen.getByRole("button", { name: /send booking link/i }));

    expect(await screen.findByText(/Email bounced/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /send booking link/i })).toBeEnabled();
  });

  it("disables the button when the member has no email", () => {
    const sendBikeBookingLink = vi.fn();
    render(<SendBookingLinkButton member={{ userId: "u1", email: null }} actions={{ sendBikeBookingLink }} />);

    const button = screen.getByRole("button", { name: /send booking link/i });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(sendBikeBookingLink).not.toHaveBeenCalled();
  });
});
