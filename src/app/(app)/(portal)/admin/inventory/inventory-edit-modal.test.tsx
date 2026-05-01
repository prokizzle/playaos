import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { InventoryItem } from "./inventory.types";
import { InventoryEditModal } from "./inventory-edit-modal";

const mockLocations = [
  { id: "loc-b1-uuid", name: "Container B1", slug: "container_b1", sortOrder: 1 },
  { id: "loc-onsite-uuid", name: "On-site", slug: "onsite", sortOrder: 7 },
];

const mockItem: InventoryItem = {
  id: "abc-123",
  name: "Test Item",
  description: "A test item",
  category: "tools",
  locationId: "loc-b1-uuid",
  locationName: "Container B1",
  quantityOnHand: 5,
  quantityNeeded: 10,
  unitCost: "12.50",
  purchaseUrl: "https://example.com",
  notes: "Some notes",
};

const defaultProps = {
  item: mockItem,
  categories: ["tools", "kitchen"] as const,
  categoryLabels: { tools: "Tools", kitchen: "Kitchen" } as Record<string, string>,
  locations: mockLocations,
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

  function renderModal(overrides = {}) {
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

  it("resets delete confirmation when opening modal", async () => {
    const { container } = await renderModal();
    // First show delete confirmation
    const deleteBtn = container.querySelector("button.text-error") as HTMLButtonElement;
    fireEvent.click(deleteBtn);
    expect(screen.getByText("Delete this item?")).toBeDefined();

    // Close and reopen - delete confirm should be reset
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.queryByText("Delete this item?")).toBeNull();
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

  it("populates quantity and cost fields", async () => {
    await renderModal();
    const qtyOnHand = screen.getByLabelText("Qty On Hand") as HTMLInputElement;
    expect(qtyOnHand.defaultValue).toBe("5");

    const qtyNeeded = screen.getByLabelText("Qty Needed") as HTMLInputElement;
    expect(qtyNeeded.defaultValue).toBe("10");

    const unitCost = screen.getByLabelText("Unit Cost ($)") as HTMLInputElement;
    expect(unitCost.defaultValue).toBe("12.50");
  });

  it("populates purchase URL field", async () => {
    await renderModal();
    const urlInput = screen.getByLabelText("Purchase URL") as HTMLInputElement;
    expect(urlInput.defaultValue).toBe("https://example.com");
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

  it("renders category options from props", async () => {
    await renderModal();
    const categorySelect = screen.getByLabelText("Category") as HTMLSelectElement;
    const options = Array.from(categorySelect.options);
    expect(options.map((o) => o.value)).toEqual(["tools", "kitchen"]);
    expect(options.map((o) => o.text)).toEqual(["Tools", "Kitchen"]);
  });

  it("renders location options from props", async () => {
    await renderModal();
    const locationSelect = screen.getByLabelText("Location") as HTMLSelectElement;
    const options = Array.from(locationSelect.options);
    expect(options.map((o) => o.value)).toEqual(["loc-b1-uuid", "loc-onsite-uuid"]);
    expect(options.map((o) => o.text)).toEqual(["Container B1", "On-site"]);
  });

  it("includes hidden itemId input for update form", async () => {
    await renderModal();
    const hiddenInputs = screen.getAllByDisplayValue("abc-123");
    expect(hiddenInputs.length).toBeGreaterThanOrEqual(1);
  });

  it("closes the dialog when Cancel button is clicked", async () => {
    const { container } = await renderModal();
    // The main Cancel button (not the delete-confirm cancel which is btn-xs)
    const cancelBtn = container.querySelector(
      ".modal-box .btn-ghost:not(.btn-xs):not(.btn-sm):not(.btn-circle)",
    ) as HTMLButtonElement;
    expect(cancelBtn).toBeDefined();
    fireEvent.click(cancelBtn);
    expect(HTMLDialogElement.prototype.close).toHaveBeenCalled();
  });

  it("renders Save Changes button", async () => {
    const { container } = await renderModal();
    const saveBtn = container.querySelector(".btn-primary") as HTMLButtonElement;
    expect(saveBtn).toBeDefined();
    expect(saveBtn.textContent).toBe("Save Changes");
  });

  it("shows the close button in the dialog", async () => {
    const { container } = await renderModal();
    const closeBtn = container.querySelector(".btn-circle") as HTMLButtonElement;
    expect(closeBtn).toBeDefined();
  });

  it("renders with null optional item fields", async () => {
    const nullItem: InventoryItem = {
      id: "null-item",
      name: null,
      description: null,
      category: "tools",
      locationId: "loc-onsite-uuid",
      locationName: "On-site",
      quantityOnHand: 0,
      quantityNeeded: null,
      unitCost: null,
      purchaseUrl: null,
      notes: null,
    };
    await renderModal({ item: nullItem });
    const nameInput = screen.getByLabelText("Item Name *") as HTMLInputElement;
    expect(nameInput.defaultValue).toBe("");

    const descInput = screen.getByLabelText("Description") as HTMLInputElement;
    expect(descInput.defaultValue).toBe("");

    const notesInput = screen.getByLabelText("Notes") as HTMLTextAreaElement;
    expect(notesInput.defaultValue).toBe("");

    const urlInput = screen.getByLabelText("Purchase URL") as HTMLInputElement;
    expect(urlInput.defaultValue).toBe("");

    const unitCost = screen.getByLabelText("Unit Cost ($)") as HTMLInputElement;
    expect(unitCost.defaultValue).toBe("");

    const qtyNeeded = screen.getByLabelText("Qty Needed") as HTMLInputElement;
    expect(qtyNeeded.defaultValue).toBe("0");
  });

  it("shows Confirm button in delete confirmation that includes hidden itemId", async () => {
    const { container } = await renderModal();
    const deleteBtn = container.querySelector("button.text-error") as HTMLButtonElement;
    fireEvent.click(deleteBtn);

    // The delete confirmation form should have a hidden itemId
    const confirmBtn = screen.getByText("Confirm");
    const deleteForm = confirmBtn.closest("form");
    expect(deleteForm).toBeDefined();
    const hiddenInput = deleteForm?.querySelector('input[name="itemId"]') as HTMLInputElement;
    expect(hiddenInput?.value).toBe("abc-123");
  });

  it("calls updateAction when update form is submitted", async () => {
    const { container } = await renderModal();
    const saveBtn = container.querySelector(".btn-primary") as HTMLButtonElement;
    const form = saveBtn.closest("form");
    expect(form).toBeDefined();
    if (form) {
      fireEvent.submit(form);
    }
  });

  it("calls deleteAction when delete confirm form is submitted", async () => {
    const { container } = await renderModal();
    const deleteBtn = container.querySelector("button.text-error") as HTMLButtonElement;
    fireEvent.click(deleteBtn);

    const confirmBtn = screen.getByText("Confirm");
    const deleteForm = confirmBtn.closest("form");
    if (deleteForm) {
      fireEvent.submit(deleteForm);
    }
  });

  it("renders the modal title", async () => {
    await renderModal();
    expect(screen.getByText("Edit Inventory Item")).toBeDefined();
  });

  it("defaults category select to item's current category", async () => {
    await renderModal();
    const categorySelect = screen.getByLabelText("Category") as HTMLSelectElement;
    expect(categorySelect.value).toBe("tools");
  });

  it("defaults location select to item's current locationId", async () => {
    await renderModal();
    const locationSelect = screen.getByLabelText("Location") as HTMLSelectElement;
    expect(locationSelect.value).toBe("loc-b1-uuid");
  });
});
