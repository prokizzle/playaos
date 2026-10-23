import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { AdminNotificationPrefs } from "@/lib/notifications/admin-notification-prefs";

import { AdminNotificationPreferences } from "./admin-notification-preferences";

describe("AdminNotificationPreferences", () => {
  const basePrefs: AdminNotificationPrefs = {
    applications: true,
    payments: true,
    shifts: true,
    logistics: true,
    shiftCoverageAlerts: false,
  };

  it("clears loading and shows an error when an update throws", async () => {
    const onUpdate = vi.fn(async () => {
      throw new Error("network down");
    });

    render(<AdminNotificationPreferences prefs={basePrefs} onUpdate={onUpdate} />);

    const toggle = screen.getAllByRole("checkbox")[0];
    fireEvent.click(toggle);

    expect(onUpdate).toHaveBeenCalledWith({ ...basePrefs, applications: false });
    expect(await screen.findByText("network down")).toBeInTheDocument();
    await waitFor(() => expect(toggle).not.toBeDisabled());
  });
});
