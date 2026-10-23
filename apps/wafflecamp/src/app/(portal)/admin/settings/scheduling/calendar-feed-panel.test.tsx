import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CalendarFeedPanel, type CalendarFeedPanelActions } from "./calendar-feed-panel";

const { refreshMock } = vi.hoisted(() => ({
  refreshMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: refreshMock,
  }),
}));

function makeActions(overrides: Partial<CalendarFeedPanelActions> = {}): CalendarFeedPanelActions {
  return {
    regenerateCalendarFeedToken: vi.fn().mockResolvedValue({ success: true, data: { token: "new-token" } }),
    ...overrides,
  };
}

function renderPanel(actions = makeActions()) {
  return render(
    <CalendarFeedPanel
      yourInterviewsUrl="webcal://wafflecamp.com/api/admin/interviews/feed/interviewer-1.ics?token=feed-token"
      allInterviewsUrl="webcal://wafflecamp.com/api/admin/interviews/feed/all.ics?token=feed-token"
      actions={actions}
    />,
  );
}

describe("CalendarFeedPanel", () => {
  beforeEach(() => {
    refreshMock.mockReset();
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  it("renders copyable feed URLs", () => {
    renderPanel();

    expect(screen.getByRole("heading", { name: /interview calendar feeds/i })).toBeDefined();
    expect(screen.getByDisplayValue(/interviewer-1\.ics\?token=feed-token/)).toBeDefined();
    expect(screen.getByDisplayValue(/all\.ics\?token=feed-token/)).toBeDefined();
  });

  it("copies the selected feed URL", async () => {
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: /copy your interviews feed url/i }));

    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
        "webcal://wafflecamp.com/api/admin/interviews/feed/interviewer-1.ics?token=feed-token",
      );
    });
    expect(screen.getByRole("button", { name: /copy your interviews feed url/i })).toHaveTextContent(/copied/i);
  });

  it("requires confirmation before regenerating the token", async () => {
    const actions = makeActions();
    renderPanel(actions);

    fireEvent.click(screen.getByRole("button", { name: /regenerate token/i }));
    expect(screen.getByRole("dialog")).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: /^regenerate$/i }));

    await waitFor(() => {
      expect(actions.regenerateCalendarFeedToken).toHaveBeenCalledOnce();
      expect(refreshMock).toHaveBeenCalledOnce();
    });
  });

  it("keeps dialog state in sync when the native dialog is canceled", () => {
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: /regenerate token/i }));
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /regenerate token/i }));
    expect(screen.getByRole("dialog")).toBeDefined();
  });

  it("shows an error when token regeneration fails", async () => {
    const actions = makeActions({
      regenerateCalendarFeedToken: vi.fn().mockResolvedValue({
        success: false,
        error: "Could not rotate token",
        code: "UNKNOWN",
      }),
    });
    renderPanel(actions);

    fireEvent.click(screen.getByRole("button", { name: /regenerate token/i }));
    fireEvent.click(screen.getByRole("button", { name: /^regenerate$/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Could not rotate token");
    });
    expect(refreshMock).not.toHaveBeenCalled();
  });
});
