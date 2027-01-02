// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import { ActivateYearButton } from "./activate-year-button";

const EVENT_ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  push.mockReset();
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
  };
});

function openAndConfirm() {
  fireEvent.click(screen.getByRole("button", { name: "Make 2026 active" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Make 2026 active" }));
}

describe("ActivateYearButton", () => {
  it("carries the event notice to bookkeeping in the URL", async () => {
    const activateYear = vi.fn().mockResolvedValue({
      success: true,
      data: [{ year: 2026, event: { eventId: EVENT_ID, link: "adopted", publication: "needs_dates", blocker: null } }],
    });
    render(<ActivateYearButton year={2026} importUnverified={false} actions={{ activateYear }} />);

    openAndConfirm();

    await waitFor(() =>
      expect(push).toHaveBeenCalledWith(`/admin/bookkeeping?campYearEvent=2026.adopted.needs_dates.-.${EVENT_ID}`),
    );
  });

  it("asks first, and says when the year is an unverified import", () => {
    const activateYear = vi.fn();
    render(<ActivateYearButton year={2026} importUnverified actions={{ activateYear }} />);

    fireEvent.click(screen.getByRole("button", { name: "Make 2026 active" }));

    expect(within(screen.getByRole("dialog")).getByText(/2026 was imported and is not verified yet/)).toBeTruthy();
    expect(activateYear).not.toHaveBeenCalled();
  });

  it("navigates straight away when there is nothing to report", async () => {
    const activateYear = vi.fn().mockResolvedValue({ success: true, data: [{ year: 2026, event: null }] });
    render(<ActivateYearButton year={2026} importUnverified={false} actions={{ activateYear }} />);

    openAndConfirm();

    await waitFor(() => expect(push).toHaveBeenCalledWith("/admin/bookkeeping"));
  });

  it("shows the action's error", async () => {
    const activateYear = vi.fn().mockResolvedValue({ success: false, error: "Year 2025 is already active." });
    render(<ActivateYearButton year={2026} importUnverified={false} actions={{ activateYear }} />);

    openAndConfirm();

    expect(await screen.findByText("Year 2025 is already active.")).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });
});
