// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SupportForm } from "./support-form";

/**
 * No module mocking needed: the action is injected, so this never pulls the server action's
 * email module graph into the test. That is the whole point of the component-action pattern.
 */

function fill() {
  fireEvent.change(screen.getByLabelText(/your name/i), { target: { value: "Ada" } });
  fireEvent.change(screen.getByLabelText(/your email/i), { target: { value: "ada@example.com" } });
  fireEvent.change(screen.getByLabelText(/subject/i), { target: { value: "Cannot sign in" } });
  fireEvent.change(screen.getByLabelText(/how can we help/i), {
    target: { value: "I get a redirect loop when signing in." },
  });
}

function submitForm() {
  fireEvent.click(screen.getByRole("button", { name: /send message/i }));
}

describe("SupportForm", () => {
  it("shows a confirmation after a successful send", async () => {
    const submitSupportRequest = vi.fn().mockResolvedValue({ success: true });
    render(<SupportForm actions={{ submitSupportRequest }} />);
    fill();
    submitForm();

    await waitFor(() => expect(screen.getByRole("status")).toBeTruthy());
    expect(submitSupportRequest).toHaveBeenCalledOnce();
  });

  it("submits the camp it was opened for", async () => {
    const submitSupportRequest = vi.fn().mockResolvedValue({ success: true });
    render(<SupportForm actions={{ submitSupportRequest }} camp="dusty-llamas" />);
    fill();
    submitForm();

    await waitFor(() => expect(submitSupportRequest).toHaveBeenCalledOnce());
    expect(submitSupportRequest.mock.calls[0]?.[0].get("camp")).toBe("dusty-llamas");
  });

  it("surfaces a returned error and keeps the form usable", async () => {
    const submitSupportRequest = vi.fn().mockResolvedValue({ success: false, error: "Subject is too long" });
    render(<SupportForm actions={{ submitSupportRequest }} />);
    fill();
    submitForm();

    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Subject is too long"));
    // The visitor must be able to correct and retry.
    expect(screen.getByRole("button", { name: /send message/i })).toBeTruthy();
  });

  it("recovers when the action throws instead of returning", async () => {
    // A server action can reject outright — dropped connection, deploy mid-request. Before the
    // try/finally this left the button spinning and disabled forever with no explanation.
    const submitSupportRequest = vi.fn().mockRejectedValue(new Error("network"));
    render(<SupportForm actions={{ submitSupportRequest }} />);
    fill();
    submitForm();

    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    const button = screen.getByRole("button", { name: /send message/i }) as HTMLButtonElement;
    expect(button.disabled, "the form must be usable again after a thrown action").toBe(false);
  });
});
