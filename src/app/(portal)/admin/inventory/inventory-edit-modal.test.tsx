import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { InventoryItem } from "./inventory.types";

const mockItem: InventoryItem = {
  id: "abc-123",
  name: "Test Item",
  description: "A test item",
  category: "tools",
  location: "container_b1",
  quantity_on_hand: 5,
  quantity_needed: 10,
  unit_cost: 12.5,
  purchase_url: "https://example.com",
  notes: "Some notes",
};

const defaultProps = {
  item: mockItem,
  categories: ["tools", "kitchen"] as const,
  categoryLabels: { tools: "Tools", kitchen: "Kitchen" } as Record<string, string>,
  locations: ["container_b1", "onsite"] as const,
  locationLabels: { container_b1: "Container B1", onsite: "On-site" } as Record<string, string>,
  updateAction: vi.fn(),
  deleteAction: vi.fn(),
};

HTMLDialogElement.prototype.showModal = vi.fn();
HTMLDialogElement.prototype.close = vi.fn();

describe("InventoryEditModal", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  async function renderModal(overrides = {}) {
    const { InventoryEditModal } = await import("./inventory-edit-modal");
    return render(<InventoryEditModal {...defaultProps} {...overrides} />);
  }

  it("renders an Edit button", async () => {
    await renderModal();
    expect(screen.getByRole("button", { name: "Edit" })).toBeDefined();
  });

  it("opens the modal dialog when Edit is clicked", async () => {
    await renderModal();
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalled();
  });

  it("populates form fields with item data", async () => {
    await renderModal();
    const nameInput = screen.getByLabelText("Item Name *") as HTMLInputElement;
    expect(nameInput.defaultValue).toBe("Test Item");

    const descInput = screen.getByLabelText("Description") as HTMLInputElement;
    expect(descInput.defaultValue).toBe("A test item");

    const notesInput = screen.getByLabelText("Notes") as HTMLTextAreaElement;
    expect(notesInput.defaultValue).toBe("Some notes");
  });

  it("shows delete confirmation when Delete is clicked", async () => {
    const { container } = await renderModal();
    const deleteBtn = container.querySelector("button.text-error");
    expect(deleteBtn).toBeDefined();
    if (deleteBtn) fireEvent.click(deleteBtn);
    expect(screen.getByText("Delete this item?")).toBeDefined();
    expect(screen.getByText("Confirm")).toBeDefined();
  });

  it("hides delete confirmation when Cancel is clicked", async () => {
    const { container } = await renderModal();
    const deleteBtn = container.querySelector("button.text-error");
    if (deleteBtn) fireEvent.click(deleteBtn);
    expect(screen.getByText("Delete this item?")).toBeDefined();

    const cancelBtn = container.querySelector(".btn-xs.btn-ghost");
    expect(cancelBtn).toBeDefined();
    if (cancelBtn) fireEvent.click(cancelBtn);
    expect(screen.queryByText("Delete this item?")).toBeNull();
  });

  it("hides category select when lockCategory is true", async () => {
    await renderModal({ lockCategory: true });
    expect(screen.queryByLabelText("Category")).toBeNull();
  });

  it("shows category select by default", async () => {
    await renderModal();
    expect(screen.getByLabelText("Category")).toBeDefined();
  });

  it("renders location options from props", async () => {
    await renderModal();
    const locationSelect = screen.getByLabelText("Location") as HTMLSelectElement;
    const options = Array.from(locationSelect.options);
    expect(options.map((o) => o.value)).toEqual(["container_b1", "onsite"]);
    expect(options.map((o) => o.text)).toEqual(["Container B1", "On-site"]);
  });

  it("includes hidden itemId input for update form", async () => {
    await renderModal();
    const hiddenInputs = screen.getAllByDisplayValue("abc-123");
    expect(hiddenInputs.length).toBeGreaterThanOrEqual(1);
  });
});
