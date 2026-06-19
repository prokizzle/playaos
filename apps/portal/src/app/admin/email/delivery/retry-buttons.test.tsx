// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRefresh = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));

import { RetryAllButton, RetryButton } from "./retry-buttons";

describe("RetryButton", () => {
  beforeEach(() => {
    mockRefresh.mockClear();
  });

  it("renders a Retry button", () => {
    const action = vi.fn().mockResolvedValue({ success: true });
    render(<RetryButton emailRetryId="retry-1" action={action} />);
    expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
  });

  it("calls the action with the retry id and refreshes on success", async () => {
    const action = vi.fn().mockResolvedValue({ success: true });
    render(<RetryButton emailRetryId="retry-1" action={action} />);

    fireEvent.click(screen.getByRole("button", { name: /retry/i }));

    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
    expect(action).toHaveBeenCalledWith("retry-1");
  });

  it("surfaces the error and does not refresh when success=false", async () => {
    const action = vi.fn().mockResolvedValue({ success: false, error: "nope" });
    render(<RetryButton emailRetryId="retry-1" action={action} />);

    fireEvent.click(screen.getByRole("button", { name: /retry/i }));

    await waitFor(() => expect(screen.getByText("nope")).toBeInTheDocument());
    expect(mockRefresh).not.toHaveBeenCalled();
  });
});

describe("RetryAllButton", () => {
  beforeEach(() => {
    mockRefresh.mockClear();
  });

  it("renders a Retry all retryable button", () => {
    const action = vi.fn().mockResolvedValue({ success: true });
    render(<RetryAllButton action={action} />);
    expect(screen.getByRole("button", { name: /retry all retryable/i })).toBeInTheDocument();
  });

  it("calls the action and refreshes on success", async () => {
    const action = vi.fn().mockResolvedValue({ success: true });
    render(<RetryAllButton action={action} />);

    fireEvent.click(screen.getByRole("button", { name: /retry all retryable/i }));

    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
    expect(action).toHaveBeenCalledTimes(1);
  });

  it("surfaces the error and does not refresh when success=false", async () => {
    const action = vi.fn().mockResolvedValue({ success: false, error: "bulk boom" });
    render(<RetryAllButton action={action} />);

    fireEvent.click(screen.getByRole("button", { name: /retry all retryable/i }));

    await waitFor(() => expect(screen.getByText("bulk boom")).toBeInTheDocument());
    expect(mockRefresh).not.toHaveBeenCalled();
  });
});
