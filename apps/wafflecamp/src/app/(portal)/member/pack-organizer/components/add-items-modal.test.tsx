import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AddItemsModal } from "./add-items-modal";

const items = [
  { id: "item-1", name: "Tent", priority: "must", isCustom: false },
  { id: "item-2", name: "Lantern", priority: "optional", isCustom: true },
];

describe("AddItemsModal", () => {
  it("renders modal with items and search", () => {
    render(
      <AddItemsModal
        binName="Blue Suitcase"
        filteredItems={items}
        search=""
        onSearchChange={vi.fn()}
        selectedItems={new Set()}
        onToggleItem={vi.fn()}
        onCancel={vi.fn()}
        onAdd={vi.fn()}
        isPending={false}
        error={null}
      />,
    );

    expect(screen.getByText("Add Items to Blue Suitcase")).toBeInTheDocument();
    expect(screen.getByText("Tent")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Search items...")).toBeInTheDocument();
  });

  it("shows error alert when error is set", () => {
    render(
      <AddItemsModal
        binName="Blue Suitcase"
        filteredItems={items}
        search=""
        onSearchChange={vi.fn()}
        selectedItems={new Set()}
        onToggleItem={vi.fn()}
        onCancel={vi.fn()}
        onAdd={vi.fn()}
        isPending={false}
        error="Failed to add items"
      />,
    );

    expect(screen.getByText("Failed to add items")).toBeInTheDocument();
  });

  it("calls onCancel when cancel clicked", () => {
    const onCancel = vi.fn();
    render(
      <AddItemsModal
        binName="Blue Suitcase"
        filteredItems={items}
        search=""
        onSearchChange={vi.fn()}
        selectedItems={new Set(["false-item-1"])}
        onToggleItem={vi.fn()}
        onCancel={onCancel}
        onAdd={vi.fn()}
        isPending={false}
        error={null}
      />,
    );

    fireEvent.click(screen.getByText("Cancel"));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("disables add button when nothing selected", () => {
    render(
      <AddItemsModal
        binName="Blue Suitcase"
        filteredItems={items}
        search=""
        onSearchChange={vi.fn()}
        selectedItems={new Set()}
        onToggleItem={vi.fn()}
        onCancel={vi.fn()}
        onAdd={vi.fn()}
        isPending={false}
        error={null}
      />,
    );

    expect(screen.getByText("Add Selected").closest("button")).toBeDisabled();
  });
});
