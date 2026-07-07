import type { FlaggedListing } from "@playa-os/db";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockModerateAction = vi.hoisted(() => vi.fn());

vi.mock("./actions", () => ({
  moderateAction: (...args: unknown[]) => mockModerateAction(...args),
}));

import { ModerationQueue } from "./moderation-client";

const FLAGGED_LISTING: FlaggedListing = {
  id: "listing-1",
  title: "Unsafe generator",
  status: "hidden",
  scope: "public",
  userId: "profile-1",
  createdAt: "2026-07-01T12:00:00.000Z",
  flagCount: 3,
  reasons: ["spam", "unsafe"],
};

describe("ModerationQueue", () => {
  beforeEach(() => {
    mockModerateAction.mockReset();
    mockModerateAction.mockResolvedValue({ ok: true });
  });

  it("renders an empty queue message when no listings are flagged", () => {
    render(<ModerationQueue items={[]} />);

    expect(screen.getByText(/queue is clear/i)).toBeInTheDocument();
  });

  it("passes the listing id and moderation action from each row button", async () => {
    render(<ModerationQueue items={[FLAGGED_LISTING]} />);

    const row = screen.getByTestId("moderation-row-listing-1");
    const restoreBtn = within(row).getByRole("button", { name: /restore/i });
    const removeBtn = within(row).getByRole("button", { name: /remove/i });

    fireEvent.click(restoreBtn);
    await waitFor(() => expect(mockModerateAction).toHaveBeenNthCalledWith(1, "listing-1", "restore"));
    await waitFor(() => expect(removeBtn).not.toBeDisabled());

    fireEvent.click(removeBtn);
    await waitFor(() => {
      expect(mockModerateAction).toHaveBeenNthCalledWith(2, "listing-1", "remove");
      expect(mockModerateAction).toHaveBeenCalledTimes(2);
    });
  });

  it("surfaces a failed moderation result without removing the row", async () => {
    mockModerateAction.mockResolvedValue({ ok: false, error: "Listing not found or already resolved." });
    render(<ModerationQueue items={[FLAGGED_LISTING]} />);

    const row = screen.getByTestId("moderation-row-listing-1");
    fireEvent.click(within(row).getByRole("button", { name: /restore/i }));

    await waitFor(() => expect(within(row).getByText("Listing not found or already resolved.")).toBeInTheDocument());
    expect(within(row).getByText("Unsafe generator")).toBeInTheDocument();
  });
});
