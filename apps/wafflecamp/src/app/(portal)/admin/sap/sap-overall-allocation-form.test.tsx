import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SapOverallAllocationForm } from "./sap-overall-allocation-form";

const refresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));

describe("SapOverallAllocationForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("calls refresh when update succeeds", async () => {
    const updateAction = vi.fn().mockResolvedValue({});

    render(<SapOverallAllocationForm year={2026} defaultTotal={50} defaultNotes="" updateAction={updateAction} />);

    fireEvent.click(screen.getByRole("button", { name: "Update Allocation" }));

    await waitFor(() => {
      expect(updateAction).toHaveBeenCalledTimes(1);
      expect(refresh).toHaveBeenCalledTimes(1);
    });
  });

  it("shows server error and does not refresh on failure", async () => {
    const updateAction = vi.fn().mockResolvedValue({ error: "Could not save" });

    render(<SapOverallAllocationForm year={2026} defaultTotal={10} defaultNotes="n" updateAction={updateAction} />);

    fireEvent.click(screen.getByRole("button", { name: "Update Allocation" }));

    expect(await screen.findByText("Could not save")).toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
  });
});
