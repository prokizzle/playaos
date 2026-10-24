import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AdminNotificationPrefs } from "@/lib/notifications/admin-notification-prefs";

const { load } = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("@/app/(portal)/member/profile/preferences-actions", () => ({ loadMemberPreferences: load }));
beforeEach(() => load.mockReset());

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

it.each([
  false,
  true,
])("does not merge a superseded reload into a later full preference write (actor switch: %s)", async (switchActor) => {
  const old = { applications: true, payments: true, shifts: true, logistics: true, shiftCoverageAlerts: false };
  const current = { ...old, applications: false, payments: false };
  let finish: ((value: unknown) => void) | undefined;
  load
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValue({ success: true, data: { emailMarketingOptIn: false, adminNotifications: current } });
  const onUpdate = vi.fn().mockResolvedValue({ success: true, data: undefined });
  const { rerender } = render(<AdminNotificationPreferences prefs={old} subjectKey="actor-a" onUpdate={onUpdate} />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Applications" }));
  await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
  rerender(
    <AdminNotificationPreferences
      prefs={current}
      subjectKey={switchActor ? "actor-b" : "actor-a"}
      onUpdate={onUpdate}
    />,
  );
  await act(async () => {
    finish?.({ success: true, data: { emailMarketingOptIn: false, adminNotifications: old } });
  });
  fireEvent.click(screen.getByRole("checkbox", { name: "Logistics & Travel" }));
  await waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(2));
  expect(onUpdate).toHaveBeenLastCalledWith({ ...current, logistics: false });
});
