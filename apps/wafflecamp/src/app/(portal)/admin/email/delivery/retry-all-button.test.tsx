import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { logError } from "@/lib/errors/logger";

import { RetryAllButton, type RetryAllButtonActions } from "./retry-all-button";

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
}));

describe("RetryAllButton", () => {
  let actions: RetryAllButtonActions;

  beforeEach(() => {
    vi.clearAllMocks();
    actions = {
      retryAllFailed: vi.fn(),
    };
  });

  it("shows successful retry counts", async () => {
    vi.mocked(actions.retryAllFailed).mockResolvedValue({ success: true, data: { retried: 3, skipped: 1 } });

    render(<RetryAllButton actions={actions} totalRetryable={4} />);

    fireEvent.click(screen.getByRole("button", { name: "Retry All (4)" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("3 retried, 1 skipped");
    expect(actions.retryAllFailed).toHaveBeenCalledTimes(1);
  }, 15000);

  it("shows nothing-to-retry and action error states", async () => {
    vi.mocked(actions.retryAllFailed).mockResolvedValueOnce({ success: true, data: { retried: 0, skipped: 0 } });
    const { rerender } = render(<RetryAllButton actions={actions} totalRetryable={0} />);

    fireEvent.click(screen.getByRole("button", { name: "Retry All (0)" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nothing to retry");

    vi.mocked(actions.retryAllFailed).mockResolvedValueOnce({
      success: false,
      error: "Retry unavailable",
      code: "UNKNOWN",
    });
    rerender(<RetryAllButton actions={actions} totalRetryable={2} />);

    fireEvent.click(screen.getByRole("button", { name: "Retry All (2)" }));
    // Use waitFor + within to avoid resolving to the stale "Nothing to retry" alert
    await waitFor(() => {
      expect(within(screen.getByRole("alert")).getByText(/Retry unavailable/)).toBeInTheDocument();
    });
  });

  it("logs thrown errors and re-enables the button", async () => {
    const thrown = new Error("network down");
    vi.mocked(actions.retryAllFailed).mockRejectedValue(thrown);

    render(<RetryAllButton actions={actions} totalRetryable={2} />);

    fireEvent.click(screen.getByRole("button", { name: "Retry All (2)" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Retry failed");
    expect(logError).toHaveBeenCalledWith(thrown, { action: "retryAllFailed" });
    await waitFor(() => expect(screen.getByRole("button", { name: "Retry All (2)" })).not.toBeDisabled());
  });
});
