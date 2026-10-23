import type { ComponentProps } from "react";

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { RefreshScholarshipButton } from "./refresh-button";

const mockRefresh = vi.fn();
type RefreshActionResult = Awaited<ReturnType<ComponentProps<typeof RefreshScholarshipButton>["action"]>>;

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));

describe("RefreshScholarshipButton", () => {
  beforeEach(() => {
    mockRefresh.mockClear();
  });

  it("shows success state and refreshes the page after syncing", async () => {
    let resolveAction: (value: RefreshActionResult) => void = () => undefined;
    const action = vi.fn(
      () =>
        new Promise<RefreshActionResult>((resolve) => {
          resolveAction = resolve;
        }),
    );

    render(<RefreshScholarshipButton scholarshipId="sch-1" action={action} />);

    const button = screen.getByRole("button", { name: /refresh/i });
    fireEvent.click(button);

    expect(button).toBeDisabled();
    expect(action).toHaveBeenCalledWith("sch-1");

    resolveAction({
      success: true,
      data: { givebutter_active: false, givebutter_used: 1 },
    });

    expect(await screen.findByRole("status")).toHaveTextContent("Synced: inactive, used 1");
    await waitFor(() => {
      expect(button).not.toBeDisabled();
    });
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it("disables refresh while scholarship maintenance mode is active", () => {
    const action = vi.fn();

    render(<RefreshScholarshipButton scholarshipId="sch-1" action={action} disabled />);

    expect(screen.getByRole("button", { name: /refresh/i })).toBeDisabled();
  });

  it("shows action errors without refreshing", async () => {
    const action = vi.fn().mockResolvedValue({
      success: false,
      error: "No Givebutter code linked",
      code: "CONFLICT",
    });

    render(<RefreshScholarshipButton scholarshipId="sch-1" action={action} />);

    fireEvent.click(screen.getByRole("button", { name: /refresh/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("No Givebutter code linked");
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it("recovers after thrown action errors", async () => {
    const action = vi.fn().mockRejectedValue(new Error("network down"));

    render(<RefreshScholarshipButton scholarshipId="sch-1" action={action} />);

    fireEvent.click(screen.getByRole("button", { name: /refresh/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("network down");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /refresh/i })).not.toBeDisabled();
    });
  });
});
