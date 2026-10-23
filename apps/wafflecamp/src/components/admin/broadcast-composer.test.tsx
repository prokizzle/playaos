import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BroadcastComposer, type BroadcastComposerActions } from "./broadcast-composer";

afterEach(() => vi.restoreAllMocks());
describe("broadcast preparation feedback", () => {
  it.each([1, undefined])("reports queued recipients without claiming delivery (total: %s)", async (total) => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const actions: BroadcastComposerActions = {
      getFilteredRecipients: vi.fn().mockResolvedValue([{ id: "p1", name: "Ada", email: "ada@example.com" }]),
      sendBroadcast: vi.fn().mockResolvedValue({ status: "queued", sent: 0, failed: 0, total }),
      getSegmentCounts: vi.fn().mockResolvedValue({ success: true, data: {} }),
      sendSegmentBroadcast: vi.fn(),
      getAvailableTags: vi.fn().mockResolvedValue([]),
      searchMembers: vi.fn().mockResolvedValue([]),
    };
    render(<BroadcastComposer actions={actions} />);
    fireEvent.click(screen.getByRole("tab", { name: "Filter" }));
    fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "News" } });
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Hello" } });
    fireEvent.click(screen.getByText("Preview Recipients"));
    const send = await screen.findByRole("button", { name: "Send to 1 recipients" });
    fireEvent.click(send);
    expect(
      await screen.findByText("Broadcast queued for 1 recipients. Preparation continues in the background."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Sent 0 emails successfully/)).not.toBeInTheDocument();
  });
});
