import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AssignedItemsSection } from "./assigned-items-section";

const assignedItems = [
  { id: "item-1", name: "Socks", priority: "must", isCustom: false },
  { id: "item-2", name: "Lantern", priority: "optional", isCustom: true },
];

describe("AssignedItemsSection", () => {
  it("renders assigned items with remove buttons", () => {
    render(
      <AssignedItemsSection
        assignedItems={assignedItems}
        isPending={false}
        canAddItems={true}
        onAddItems={vi.fn()}
        onRemove={vi.fn()}
      />,
    );

    expect(screen.getByText("Socks")).toBeInTheDocument();
    expect(screen.getByText("Lantern")).toBeInTheDocument();
    expect(screen.getByText("Must")).toBeInTheDocument();
  });

  it("shows empty state when no assigned items", () => {
    render(
      <AssignedItemsSection
        assignedItems={[]}
        isPending={false}
        canAddItems={true}
        onAddItems={vi.fn()}
        onRemove={vi.fn()}
      />,
    );

    expect(screen.getByText("No items in this bin yet. Add items to get started.")).toBeInTheDocument();
  });

  it("calls onAddItems when add button clicked", () => {
    const onAddItems = vi.fn();
    render(
      <AssignedItemsSection
        assignedItems={assignedItems}
        isPending={false}
        canAddItems={true}
        onAddItems={onAddItems}
        onRemove={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByText("Add Items"));
    expect(onAddItems).toHaveBeenCalledOnce();
  });

  it("disables add button when canAddItems is false", () => {
    render(
      <AssignedItemsSection
        assignedItems={assignedItems}
        isPending={false}
        canAddItems={false}
        onAddItems={vi.fn()}
        onRemove={vi.fn()}
      />,
    );

    expect(screen.getByText("Add Items")).toBeDisabled();
  });
});
