// @vitest-environment jsdom

import { EventReadOnlyError } from "@playa-os/portal-infra/errors/errors";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AttendanceGate } from "./attendance-gate";

const mockRefresh = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));

vi.mock("next/image", () => ({
  default: () => <span data-testid="attendance-logo" />,
}));

describe("AttendanceGate", () => {
  beforeEach(() => {
    mockRefresh.mockClear();
  });

  it("uses the selected event name in the attendance prompt", () => {
    render(
      <AttendanceGate
        memberName="Jane"
        eventName="Love Burn 2031"
        actions={{ setAttendanceResponse: vi.fn() }}
        logoSrc="/test-logo.png"
      />,
    );

    expect(
      screen.getByText("Before we get started, we need to know — are you joining us for Love Burn 2031?"),
    ).toBeInTheDocument();
  });

  it.each([
    ["Yes, I'm attending!", "attending"],
    ["Not this event", "not_attending"],
    ["I'm not sure yet", "undecided"],
  ] as const)("submits %s as %s", async (buttonName, response) => {
    const setAttendanceResponse = vi.fn().mockResolvedValue({ success: true });

    render(
      <AttendanceGate
        memberName="Jane"
        eventName="Love Burn"
        actions={{ setAttendanceResponse }}
        logoSrc="/test-logo.png"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: buttonName }));

    await waitFor(() => {
      expect(setAttendanceResponse).toHaveBeenCalledWith(response);
      expect(mockRefresh).toHaveBeenCalled();
    });
  });

  it("shows an error message and re-enables buttons on failure", async () => {
    const setAttendanceResponse = vi.fn().mockResolvedValue({ success: false, error: "Save failed" });

    render(
      <AttendanceGate
        memberName="Jane"
        eventName="Love Burn"
        actions={{ setAttendanceResponse }}
        logoSrc="/test-logo.png"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Yes, I'm attending!" }));

    await waitFor(() => {
      expect(
        screen.getByText("We couldn't save your attendance response. Please try again in a moment."),
      ).toBeInTheDocument();
    });
    expect(mockRefresh).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Yes, I'm attending!" })).not.toBeDisabled();
  });

  it("shows the read-only copy when the event is archived", async () => {
    const setAttendanceResponse = vi.fn().mockResolvedValue({
      success: false,
      code: "EVENT_READ_ONLY",
      error: EventReadOnlyError.MESSAGE,
    });

    render(
      <AttendanceGate
        memberName="Jane"
        eventName="Love Burn"
        actions={{ setAttendanceResponse }}
        logoSrc="/test-logo.png"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Yes, I'm attending!" }));

    await waitFor(() => {
      expect(screen.getByText("This event is archived and read-only")).toBeInTheDocument();
    });
    expect(mockRefresh).not.toHaveBeenCalled();
  });
});
