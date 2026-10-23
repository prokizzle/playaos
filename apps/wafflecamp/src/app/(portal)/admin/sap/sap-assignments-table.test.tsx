import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SapAssignmentsTable, type SapTableAssignment } from "./sap-assignments-table";

const refresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));

describe("SapAssignmentsTable", () => {
  const sample: SapTableAssignment = {
    id: "a1",
    userId: "u1",
    sapNumber: "SN-1",
    memberName: "Test Member",
    memberEmail: "m@example.com",
    vehicleDescription: null,
    licensePlate: null,
    arrivalDate: null,
    memberArrivalDate: null,
    notes: null,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute("open");
    });
  });

  it("shows edit failure inside the modal", async () => {
    const updateAction = vi.fn().mockResolvedValue({ error: "Save failed" });
    const deleteAction = vi.fn();

    render(<SapAssignmentsTable assignments={[sample]} updateAction={updateAction} deleteAction={deleteAction} />);

    fireEvent.click(screen.getByTitle("Edit"));

    const dialog = document.querySelector("dialog");
    expect(dialog).not.toBeNull();
    const form = dialog?.querySelector("form[action]");
    expect(form).not.toBeNull();

    fireEvent.submit(form!);

    await waitFor(() => {
      expect(updateAction).toHaveBeenCalledTimes(1);
      expect(screen.getByText("Save failed")).toBeInTheDocument();
    });

    expect(dialog?.querySelector(".alert-error")).not.toBeNull();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("closes dialog and refreshes on successful update", async () => {
    const updateAction = vi.fn().mockResolvedValue({});
    const deleteAction = vi.fn();

    render(<SapAssignmentsTable assignments={[sample]} updateAction={updateAction} deleteAction={deleteAction} />);

    fireEvent.click(screen.getByTitle("Edit"));

    const dialog = document.querySelector("dialog");
    expect(dialog).not.toBeNull();
    const form = dialog?.querySelector("form[action]");
    expect(form).not.toBeNull();

    fireEvent.submit(form!);

    await waitFor(() => {
      expect(updateAction).toHaveBeenCalledTimes(1);
      expect(refresh).toHaveBeenCalledTimes(1);
    });

    expect(dialog!.hasAttribute("open")).toBe(false);
  });

  it("refreshes on successful delete", async () => {
    const updateAction = vi.fn();
    const deleteAction = vi.fn().mockResolvedValue({});

    render(<SapAssignmentsTable assignments={[sample]} updateAction={updateAction} deleteAction={deleteAction} />);

    fireEvent.click(screen.getByTitle("Remove"));

    await waitFor(() => {
      expect(deleteAction).toHaveBeenCalledTimes(1);
      expect(refresh).toHaveBeenCalledTimes(1);
    });
  });

  it("shows error alert outside modal on failed delete", async () => {
    const updateAction = vi.fn();
    const deleteAction = vi.fn().mockResolvedValue({ error: "Delete failed" });

    render(<SapAssignmentsTable assignments={[sample]} updateAction={updateAction} deleteAction={deleteAction} />);

    fireEvent.click(screen.getByTitle("Remove"));

    await waitFor(() => {
      expect(deleteAction).toHaveBeenCalledTimes(1);
      expect(screen.getByText("Delete failed")).toBeInTheDocument();
    });

    expect(refresh).not.toHaveBeenCalled();
  });

  it("closes dialog via X button", async () => {
    const updateAction = vi.fn().mockResolvedValue({ error: "Save failed" });
    const deleteAction = vi.fn();

    render(<SapAssignmentsTable assignments={[sample]} updateAction={updateAction} deleteAction={deleteAction} />);

    fireEvent.click(screen.getByTitle("Edit"));

    const dialog = document.querySelector("dialog");
    expect(dialog).not.toBeNull();
    const form = dialog?.querySelector("form[action]");
    expect(form).not.toBeNull();

    fireEvent.submit(form!);

    await waitFor(() => {
      expect(screen.getByText("Save failed")).toBeInTheDocument();
    });

    fireEvent.click(dialog!.querySelector(".btn-square")!);

    expect(dialog!.hasAttribute("open")).toBe(false);
  });
});
