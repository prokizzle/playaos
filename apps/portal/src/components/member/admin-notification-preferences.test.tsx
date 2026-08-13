import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AdminNotificationPreferences, type AdminNotificationPrefs } from "./admin-notification-preferences";

const prefs: AdminNotificationPrefs = { applications: true, payments: false, shifts: true, logistics: true };

describe("AdminNotificationPreferences", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("renders a toggle per notification type reflecting the initial prefs", () => {
    render(<AdminNotificationPreferences prefs={prefs} onUpdate={vi.fn()} />);

    expect(screen.getByLabelText(/applications/i)).toBeChecked();
    expect(screen.getByLabelText(/^payments/i)).not.toBeChecked();
    expect(screen.getByLabelText(/shifts & scheduling/i)).toBeChecked();
    expect(screen.getByLabelText(/logistics & travel/i)).toBeChecked();
  });

  it("calls onUpdate with the toggled value and reflects it once it resolves", async () => {
    const onUpdate = vi.fn().mockResolvedValue({ success: true, data: undefined });
    render(<AdminNotificationPreferences prefs={prefs} onUpdate={onUpdate} />);

    fireEvent.click(screen.getByLabelText(/^payments/i));

    expect(onUpdate).toHaveBeenCalledWith({ ...prefs, payments: true });
    // The toggle's checkbox is the same DOM node before and after the update, so
    // findByLabelText resolves immediately without waiting for the state change —
    // poll on the checked state explicitly instead.
    await waitFor(() => expect(screen.getByLabelText(/^payments/i)).toBeChecked());
  });

  it("shows the error and reverts the toggle when onUpdate fails", async () => {
    const onUpdate = vi
      .fn()
      .mockResolvedValue({ success: false, error: "Failed to save preferences", code: "UNKNOWN" });
    render(<AdminNotificationPreferences prefs={prefs} onUpdate={onUpdate} />);

    fireEvent.click(screen.getByLabelText(/^payments/i));

    expect(await screen.findByText("Failed to save preferences")).toBeInTheDocument();
    // Reverted — still unchecked, matching the original prefs.
    expect(screen.getByLabelText(/^payments/i)).not.toBeChecked();
  });

  it("disables every toggle while one update is in flight", () => {
    // biome-ignore lint/suspicious/noEmptyBlockStatements: never-resolving promise to keep the update pending
    const onUpdate = vi.fn(() => new Promise<never>(() => {}));
    render(<AdminNotificationPreferences prefs={prefs} onUpdate={onUpdate} />);

    fireEvent.click(screen.getByLabelText(/^payments/i));

    expect(screen.getByLabelText(/^payments/i)).toBeDisabled();
    expect(screen.getByLabelText(/applications/i)).toBeDisabled();
  });
});
