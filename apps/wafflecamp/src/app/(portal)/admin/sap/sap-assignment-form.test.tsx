import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SapAssignmentForm } from "./sap-assignment-form";

const refresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));

const members = [
  { id: "u1", name: "Alice Smith", email: "alice@example.com" },
  { id: "u2", name: "Bob Jones", email: "bob@example.com" },
];

const availableDays = [
  { date: "2026-08-24", remaining: 3 },
  { date: "2026-08-25", remaining: 1 },
];

describe("SapAssignmentForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows only the assign button in collapsed state", () => {
    render(<SapAssignmentForm members={members} year={2026} createAction={vi.fn()} />);

    expect(screen.getByRole("button", { name: "+ Assign SAP" })).toBeInTheDocument();
    expect(screen.queryByText("Assign New SAP")).not.toBeInTheDocument();
    expect(document.querySelector("form")).not.toBeInTheDocument();
  });

  it("expands to show the form when the assign button is clicked", () => {
    render(<SapAssignmentForm members={members} year={2026} createAction={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "+ Assign SAP" }));

    expect(screen.getByText("Assign New SAP")).toBeInTheDocument();
    expect(document.querySelector("form[action]")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "+ Assign SAP" })).not.toBeInTheDocument();
  });

  it("collapses back to button when Cancel is clicked", () => {
    render(<SapAssignmentForm members={members} year={2026} createAction={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "+ Assign SAP" }));
    expect(screen.getByText("Assign New SAP")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.getByRole("button", { name: "+ Assign SAP" })).toBeInTheDocument();
    expect(screen.queryByText("Assign New SAP")).not.toBeInTheDocument();
  });

  it("calls refresh and collapses form on successful submit", async () => {
    const createAction = vi.fn().mockResolvedValue({});

    render(<SapAssignmentForm members={members} year={2026} createAction={createAction} />);

    fireEvent.click(screen.getByRole("button", { name: "+ Assign SAP" }));
    fireEvent.submit(document.querySelector("form[action]")!);

    await waitFor(() => {
      expect(createAction).toHaveBeenCalledTimes(1);
      expect(refresh).toHaveBeenCalledTimes(1);
    });

    expect(screen.getByRole("button", { name: "+ Assign SAP" })).toBeInTheDocument();
    expect(screen.queryByText("Assign New SAP")).not.toBeInTheDocument();
  });

  it("shows error alert and does not refresh when createAction returns an error", async () => {
    const createAction = vi.fn().mockResolvedValue({ error: "Member already assigned" });

    render(<SapAssignmentForm members={members} year={2026} createAction={createAction} />);

    fireEvent.click(screen.getByRole("button", { name: "+ Assign SAP" }));
    fireEvent.submit(document.querySelector("form[action]")!);

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("Member already assigned")).toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();

    // Form should remain expanded
    expect(screen.getByText("Assign New SAP")).toBeInTheDocument();
  });

  it("renders Playa Start Date as a select when availableDays are provided", () => {
    render(<SapAssignmentForm members={members} year={2026} createAction={vi.fn()} availableDays={availableDays} />);

    fireEvent.click(screen.getByRole("button", { name: "+ Assign SAP" }));

    const arrivalField = document.getElementById("sap-arrival-date");
    expect(arrivalField?.tagName).toBe("SELECT");
    expect(screen.getByText(/Select access date/)).toBeInTheDocument();
  });

  it("renders Playa Start Date as a date input when availableDays are not provided", () => {
    render(<SapAssignmentForm members={members} year={2026} createAction={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "+ Assign SAP" }));

    const arrivalField = document.getElementById("sap-arrival-date");
    expect(arrivalField?.tagName).toBe("INPUT");
    expect(arrivalField).toHaveAttribute("type", "date");
  });
});
