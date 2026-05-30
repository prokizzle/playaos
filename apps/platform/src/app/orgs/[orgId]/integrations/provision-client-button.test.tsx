import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRefresh = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));

import { ProvisionClientButton } from "./provision-client-button";

describe("ProvisionClientButton", () => {
  beforeEach(() => {
    mockRefresh.mockClear();
  });

  it("renders the submit button", () => {
    const action = vi.fn().mockResolvedValue({ ok: false, error: "boom" });
    render(<ProvisionClientButton action={action} />);
    expect(screen.getByRole("button", { name: /provision client/i })).toBeInTheDocument();
  });

  it("surfaces the error returned by the action after submitting", async () => {
    const action = vi.fn().mockResolvedValue({ ok: false, error: "boom" });
    render(<ProvisionClientButton action={action} />);

    fireEvent.click(screen.getByRole("button", { name: /provision client/i }));

    await waitFor(() => expect(screen.getByText("boom")).toBeInTheDocument());
  });

  it("renders the success status and refreshes the router on { ok: true }", async () => {
    const action = vi.fn().mockResolvedValue({ ok: true });
    render(<ProvisionClientButton action={action} />);

    fireEvent.click(screen.getByRole("button", { name: /provision client/i }));

    await waitFor(() => expect(screen.getByRole("status")).toBeInTheDocument());
    // useEffect on state.ok fires after the status renders — poll separately so we don't race the effect.
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  });
});
