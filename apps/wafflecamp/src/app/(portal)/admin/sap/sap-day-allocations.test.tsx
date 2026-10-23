import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { type DayAllocation, SapDayAllocations } from "./sap-day-allocations";

const refresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));

describe("SapDayAllocations", () => {
  const sampleDay: DayAllocation = {
    id: "d1",
    accessDate: "2026-08-01",
    slotsAvailable: 5,
    assignedCount: 2,
    remaining: 3,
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
    const updateAction = vi.fn().mockResolvedValue({ error: "Update failed" });
    const addAction = vi.fn();
    const deleteAction = vi.fn();

    render(
      <SapDayAllocations
        dayAllocations={[sampleDay]}
        year={2026}
        addAction={addAction}
        updateAction={updateAction}
        deleteAction={deleteAction}
      />,
    );

    fireEvent.click(screen.getByTitle("Edit"));

    const dialog = document.querySelector("dialog");
    expect(dialog).not.toBeNull();
    const form = dialog?.querySelector("form[action]");
    expect(form).not.toBeNull();

    fireEvent.submit(form!);

    await waitFor(() => {
      expect(updateAction).toHaveBeenCalledTimes(1);
      expect(screen.getByText("Update failed")).toBeInTheDocument();
    });

    expect(dialog?.querySelector(".alert-error")).not.toBeNull();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("handleAdd success: hides form and calls router.refresh", async () => {
    const addAction = vi.fn().mockResolvedValue({});
    const updateAction = vi.fn();
    const deleteAction = vi.fn();

    render(
      <SapDayAllocations
        dayAllocations={[sampleDay]}
        year={2026}
        addAction={addAction}
        updateAction={updateAction}
        deleteAction={deleteAction}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Add Day/i }));

    const form = document.querySelector("form[action]");
    expect(form).not.toBeNull();

    fireEvent.submit(form!);

    await waitFor(() => {
      expect(addAction).toHaveBeenCalledTimes(1);
      expect(refresh).toHaveBeenCalledTimes(1);
    });

    expect(document.querySelector("form[action]")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("handleAdd failure: shows formError and does not call router.refresh", async () => {
    const addAction = vi.fn().mockResolvedValue({ error: "Add failed" });
    const updateAction = vi.fn();
    const deleteAction = vi.fn();

    render(
      <SapDayAllocations
        dayAllocations={[sampleDay]}
        year={2026}
        addAction={addAction}
        updateAction={updateAction}
        deleteAction={deleteAction}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Add Day/i }));

    const form = document.querySelector("form[action]");
    expect(form).not.toBeNull();

    fireEvent.submit(form!);

    await waitFor(() => {
      expect(addAction).toHaveBeenCalledTimes(1);
      expect(screen.getByText("Add failed")).toBeInTheDocument();
    });

    expect(refresh).not.toHaveBeenCalled();
  });

  it("handleUpdate success: closes dialog and calls router.refresh", async () => {
    const updateAction = vi.fn().mockResolvedValue({});
    const addAction = vi.fn();
    const deleteAction = vi.fn();

    render(
      <SapDayAllocations
        dayAllocations={[sampleDay]}
        year={2026}
        addAction={addAction}
        updateAction={updateAction}
        deleteAction={deleteAction}
      />,
    );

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

    expect(dialog?.hasAttribute("open")).toBe(false);
  });

  it("handleDelete success: calls router.refresh", async () => {
    const deleteAction = vi.fn().mockResolvedValue({});
    const addAction = vi.fn();
    const updateAction = vi.fn();
    const deletableDay: DayAllocation = { ...sampleDay, assignedCount: 0, remaining: 5 };

    render(
      <SapDayAllocations
        dayAllocations={[deletableDay]}
        year={2026}
        addAction={addAction}
        updateAction={updateAction}
        deleteAction={deleteAction}
      />,
    );

    fireEvent.click(screen.getByTitle("Remove"));

    await waitFor(() => {
      expect(deleteAction).toHaveBeenCalledTimes(1);
      expect(refresh).toHaveBeenCalledTimes(1);
    });

    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("handleDelete failure: shows formError and does not call router.refresh", async () => {
    const deleteAction = vi.fn().mockResolvedValue({ error: "Delete failed" });
    const addAction = vi.fn();
    const updateAction = vi.fn();
    const deletableDay: DayAllocation = { ...sampleDay, assignedCount: 0, remaining: 5 };

    render(
      <SapDayAllocations
        dayAllocations={[deletableDay]}
        year={2026}
        addAction={addAction}
        updateAction={updateAction}
        deleteAction={deleteAction}
      />,
    );

    fireEvent.click(screen.getByTitle("Remove"));

    await waitFor(() => {
      expect(deleteAction).toHaveBeenCalledTimes(1);
      expect(screen.getByText("Delete failed")).toBeInTheDocument();
    });

    expect(refresh).not.toHaveBeenCalled();
  });

  it("closeEdit via X button: removes open attribute from dialog", async () => {
    const updateAction = vi.fn();
    const addAction = vi.fn();
    const deleteAction = vi.fn();

    render(
      <SapDayAllocations
        dayAllocations={[sampleDay]}
        year={2026}
        addAction={addAction}
        updateAction={updateAction}
        deleteAction={deleteAction}
      />,
    );

    fireEvent.click(screen.getByTitle("Edit"));

    const dialog = document.querySelector("dialog");
    expect(dialog?.hasAttribute("open")).toBe(true);

    fireEvent.click(dialog!.querySelector(".btn-square")!);

    expect(dialog?.hasAttribute("open")).toBe(false);
  });
});
