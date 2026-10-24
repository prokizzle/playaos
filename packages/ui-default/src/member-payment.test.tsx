import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { MemberPayment } from "./member-payment";

const checkout = { provider: "givebutter" as const, url: "https://givebutter.com/camp", modalSupported: true };
it("renders host eligibility without requesting checkout", () => {
  const getCheckout = vi.fn();
  render(
    <MemberPayment
      unavailableReason="Payment collection is not configured."
      label="Pay dues"
      actions={{ getCheckout }}
    />,
  );
  expect(screen.getByRole("button", { name: "Pay dues" })).toBeDisabled();
  expect(screen.getByText("Payment collection is not configured.")).toBeVisible();
  expect(getCheckout).not.toHaveBeenCalled();
});
it("separates external checkout from canonical payment confirmation", async () => {
  const confirmPayment = vi.fn().mockResolvedValue("confirmed");
  render(
    <MemberPayment actions={{ getCheckout: async () => checkout, openCheckout: () => "opened", confirmPayment }} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Continue to payment" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Payment confirmation is pending"));
  expect(screen.queryByText("Payment confirmed.")).toBeNull();
  expect(confirmPayment).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Reopen checkout" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Check payment status" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Payment confirmed."));
  expect(screen.getByRole("button", { name: "Continue to payment" })).toBeDisabled();
  expect(screen.queryByRole("button", { name: "Check payment status" })).toBeNull();
});
it("surfaces unsafe descriptors without calling the host launcher", async () => {
  const openCheckout = vi.fn();
  render(
    <MemberPayment
      actions={{ getCheckout: async () => ({ ...checkout, url: "javascript:alert(1)" }), openCheckout }}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Continue to payment" }));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Payment checkout URL is unavailable."));
  expect(openCheckout).not.toHaveBeenCalled();
  expect(screen.queryByRole("status")).toBeNull();
});
