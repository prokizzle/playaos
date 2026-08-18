// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MeetingCard } from "./meeting-card";

const meeting = {
  id: "meeting-1",
  title: "All-Hands",
  description: null,
  isMandatory: false,
  targetGroup: "all_members",
  date_options: [],
};

describe("MeetingCard", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("does not call deleteMeeting on the first click (requires confirmation)", () => {
    const deleteMeeting = vi.fn().mockResolvedValue({ success: true, data: undefined });
    render(<MeetingCard meeting={meeting} actions={{ deleteMeeting }} />);

    fireEvent.click(screen.getByRole("button", { name: /^delete meeting/i }));
    expect(deleteMeeting).not.toHaveBeenCalled();
  });

  it("calls actions.deleteMeeting with the meeting id on the confirming click", async () => {
    const deleteMeeting = vi.fn().mockResolvedValue({ success: true, data: undefined });
    render(<MeetingCard meeting={meeting} actions={{ deleteMeeting }} />);

    fireEvent.click(screen.getByRole("button", { name: /^delete meeting/i }));
    fireEvent.click(screen.getByRole("button", { name: /^confirm delete meeting/i }));

    expect(deleteMeeting).toHaveBeenCalledWith("meeting-1");
  });

  it("surfaces the error and resets the confirming state when deleteMeeting fails", async () => {
    const deleteMeeting = vi.fn().mockResolvedValue({ success: false, error: "Meeting not found", code: "NOT_FOUND" });
    render(<MeetingCard meeting={meeting} actions={{ deleteMeeting }} />);

    fireEvent.click(screen.getByRole("button", { name: /^delete meeting/i }));
    fireEvent.click(screen.getByRole("button", { name: /^confirm delete meeting/i }));

    // Both assertions inside one waitFor so a slow re-render can't be read mid-flight.
    await waitFor(() => {
      expect(screen.getByText("Meeting not found")).toBeInTheDocument();
      // Confirming state reset — the button reads "Delete", not "Confirm", again.
      expect(screen.getByRole("button", { name: /^delete meeting/i })).toBeInTheDocument();
    });
  });
});
