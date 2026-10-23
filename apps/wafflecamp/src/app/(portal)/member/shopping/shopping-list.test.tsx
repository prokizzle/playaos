import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ShoppingListActions } from "./shopping-list";
import { ShoppingList } from "./shopping-list";

const mockActions: ShoppingListActions = {
  updateItemStatus: vi.fn().mockResolvedValue({ success: true }),
  addCustomItem: vi.fn().mockResolvedValue({ success: true }),
  deleteCustomItem: vi.fn().mockResolvedValue({ success: true }),
};

const categories = [
  { id: "cat-1", name: "Clothing", sort_order: 1 },
  { id: "cat-2", name: "Gear", sort_order: 2 },
];

const NEED_ITEMS = [
  {
    id: "item-1",
    category_id: "cat-1",
    name: "Socks",
    priority: "must",
    notes: null,
    sort_order: 1,
    status: "need",
    isCustom: false,
  },
  {
    id: "item-2",
    category_id: "cat-1",
    name: "Jacket",
    priority: "nice",
    notes: "Bring a warm one",
    sort_order: 2,
    status: "need",
    isCustom: false,
  },
  {
    id: "item-3",
    category_id: "cat-2",
    name: "Tent",
    priority: "must",
    notes: null,
    sort_order: 3,
    status: "need",
    isCustom: false,
  },
  {
    id: "item-4",
    category_id: "cat-2",
    name: "Lantern",
    priority: "optional",
    notes: null,
    sort_order: 4,
    status: "need",
    isCustom: true,
  },
];

const MIXED_ITEMS = [
  {
    id: "item-1",
    category_id: "cat-1",
    name: "Socks",
    priority: "must",
    notes: null,
    sort_order: 1,
    status: "have",
    isCustom: false,
  },
  {
    id: "item-2",
    category_id: "cat-1",
    name: "Jacket",
    priority: "nice",
    notes: null,
    sort_order: 2,
    status: "need",
    isCustom: false,
  },
  {
    id: "item-3",
    category_id: "cat-2",
    name: "Tent",
    priority: "must",
    notes: null,
    sort_order: 3,
    status: "need",
    isCustom: false,
  },
  {
    id: "item-4",
    category_id: "cat-2",
    name: "Lantern",
    priority: "optional",
    notes: null,
    sort_order: 4,
    status: "have",
    isCustom: true,
  },
];

describe("ShoppingList", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders all need items with checkboxes", () => {
    render(<ShoppingList categories={categories} items={NEED_ITEMS} actions={mockActions} />);

    expect(screen.getByLabelText("Mark Socks as acquired")).toBeInTheDocument();
    expect(screen.getByLabelText("Mark Jacket as acquired")).toBeInTheDocument();
    expect(screen.getByLabelText("Mark Tent as acquired")).toBeInTheDocument();
    expect(screen.getByLabelText("Mark Lantern as acquired")).toBeInTheDocument();
  });

  it("sorts items by priority: must before nice before optional", () => {
    render(<ShoppingList categories={categories} items={NEED_ITEMS} actions={mockActions} />);

    const listItems = screen.getAllByRole("listitem");
    const names = listItems.map((li) => li.textContent);
    const socksIndex = names.findIndex((n) => n!.includes("Socks"));
    const tentIndex = names.findIndex((n) => n!.includes("Tent"));
    const jacketIndex = names.findIndex((n) => n!.includes("Jacket"));
    const lanternIndex = names.findIndex((n) => n!.includes("Lantern"));

    // Must items (Socks, Tent) before Nice (Jacket) before Optional (Lantern)
    expect(socksIndex).toBeLessThan(jacketIndex);
    expect(tentIndex).toBeLessThan(jacketIndex);
    expect(jacketIndex).toBeLessThan(lanternIndex);
  });

  it("shows priority badges next to item names", () => {
    render(<ShoppingList categories={categories} items={NEED_ITEMS} actions={mockActions} />);

    // 2 "Must" items (Socks, Tent), 1 "Nice" (Jacket), 1 "Optional" (Lantern)
    expect(screen.getAllByText("Must")).toHaveLength(2);
    expect(screen.getByText("Nice")).toBeInTheDocument();
    expect(screen.getByText("Optional")).toBeInTheDocument();
  });

  it("calls updateItemStatus with 'have' when checkbox is checked", async () => {
    render(<ShoppingList categories={categories} items={NEED_ITEMS} actions={mockActions} />);

    fireEvent.click(screen.getByLabelText("Mark Socks as acquired"));

    await waitFor(() => {
      expect(mockActions.updateItemStatus).toHaveBeenCalledWith("item-1", "have", false);
    });
  });

  it("applies strikethrough and opacity when item is checked", () => {
    render(<ShoppingList categories={categories} items={NEED_ITEMS} actions={mockActions} />);

    const checkbox = screen.getByLabelText("Mark Socks as acquired");
    fireEvent.click(checkbox);

    const nameSpan = screen.getByText("Socks");
    expect(nameSpan).toHaveClass("line-through");
  });

  it("shows empty state when no items need shopping", () => {
    render(<ShoppingList categories={categories} items={[]} actions={mockActions} />);

    expect(screen.getByText(/No items to shop for/)).toBeInTheDocument();
  });

  it("shows progress with X of Y acquired format", () => {
    render(<ShoppingList categories={categories} items={NEED_ITEMS} actions={mockActions} />);

    expect(screen.getByText("0 of 4 acquired")).toBeInTheDocument();
  });

  it("shows delete button only for custom items", () => {
    render(<ShoppingList categories={categories} items={NEED_ITEMS} actions={mockActions} />);

    const deleteButtons = screen.getAllByRole("button", { name: /Delete custom item/i });
    expect(deleteButtons).toHaveLength(1);
  });

  it("shows add item button that opens form", () => {
    render(<ShoppingList categories={categories} items={NEED_ITEMS} actions={mockActions} />);

    fireEvent.click(screen.getByText("Add Item"));

    expect(screen.getByPlaceholderText("Item name *")).toBeInTheDocument();
  });

  it("renders short notes inline without truncation", () => {
    render(<ShoppingList categories={categories} items={NEED_ITEMS} actions={mockActions} />);

    expect(screen.getByText("Bring a warm one")).toBeInTheDocument();
    expect(screen.queryByText("more")).not.toBeInTheDocument();
  });

  it("sorts incomplete items before complete, then by priority within each group", () => {
    render(<ShoppingList categories={categories} items={MIXED_ITEMS} actions={mockActions} />);

    const listItems = screen.getAllByRole("listitem");
    const names = listItems.map((li) => li.textContent);

    const jacketIndex = names.findIndex((n) => n!.includes("Jacket")); // need, nice
    const tentIndex = names.findIndex((n) => n!.includes("Tent")); // need, must
    const socksIndex = names.findIndex((n) => n!.includes("Socks")); // have, must
    const lanternIndex = names.findIndex((n) => n!.includes("Lantern")); // have, optional

    // Incomplete (Tent, Jacket) before complete (Socks, Lantern)
    expect(tentIndex).toBeLessThan(socksIndex);
    expect(jacketIndex).toBeLessThan(socksIndex);
    expect(tentIndex).toBeLessThan(lanternIndex);
    expect(jacketIndex).toBeLessThan(lanternIndex);

    // Within incomplete: Must (Tent) before Nice (Jacket)
    expect(tentIndex).toBeLessThan(jacketIndex);

    // Within complete: Must (Socks) before Optional (Lantern)
    expect(socksIndex).toBeLessThan(lanternIndex);
  });
});
