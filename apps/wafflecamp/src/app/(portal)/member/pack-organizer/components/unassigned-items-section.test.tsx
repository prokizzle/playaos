import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { UnassignedItemsSection } from "./unassigned-items-section";

const bins = [{ id: "bin-1", name: "Blue Suitcase", transport_type: "carrying", sort_order: 0, itemCount: 1 }];
const items = [
  { id: "item-1", name: "Socks", priority: "must", isCustom: false },
  { id: "item-2", name: "Jacket", priority: "nice", isCustom: false },
];

describe("UnassignedItemsSection", () => {
  it("renders items with assign buttons when bins exist", () => {
    render(
      <UnassignedItemsSection
        unassignedItems={items}
        filteredItems={items}
        search=""
        onSearchChange={vi.fn()}
        bins={bins}
        assigningItemId={null}
        isPending={false}
        error={null}
        onStartAssign={vi.fn()}
        onCancelAssign={vi.fn()}
        onAssign={vi.fn()}
      />,
    );

    expect(screen.getByText("Socks")).toBeInTheDocument();
    expect(screen.getAllByText("Assign")).toHaveLength(2);
  });

  it("shows empty message when all items assigned", () => {
    render(
      <UnassignedItemsSection
        unassignedItems={[]}
        filteredItems={[]}
        search=""
        onSearchChange={vi.fn()}
        bins={bins}
        assigningItemId={null}
        isPending={false}
        error={null}
        onStartAssign={vi.fn()}
        onCancelAssign={vi.fn()}
        onAssign={vi.fn()}
      />,
    );

    expect(screen.getByText("All items assigned to bins!")).toBeInTheDocument();
  });

  it("calls onAssign when a bin is chosen", () => {
    const onAssign = vi.fn();
    render(
      <UnassignedItemsSection
        unassignedItems={items}
        filteredItems={items}
        search=""
        onSearchChange={vi.fn()}
        bins={bins}
        assigningItemId="item-1"
        isPending={false}
        error={null}
        onStartAssign={vi.fn()}
        onCancelAssign={vi.fn()}
        onAssign={onAssign}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Blue Suitcase" }));
    expect(onAssign).toHaveBeenCalledWith("bin-1", "item-1", false);
  });
});
