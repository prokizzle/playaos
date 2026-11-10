import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PackingListActions } from "./packing-list";
import { PackingList } from "./packing-list";
import type { PackingListItem } from "./types/packing-list-item";

const mockActions: PackingListActions = {
  updateItemStatus: vi.fn().mockResolvedValue({ success: true }),
  addCustomItem: vi.fn().mockResolvedValue({ success: true }),
  deleteCustomItem: vi.fn().mockResolvedValue({ success: true }),
};

const categories = [
  { id: "cat-1", name: "Clothing", sort_order: 1 },
  { id: "cat-2", name: "Gear", sort_order: 2 },
];

const LONG_NOTE =
  "Rental vehicle companies have limitations around Burning Man & the ones that allow it get booked up very early in the spring so plan ahead of renting";

const OTHER_LONG_NOTE =
  "Propane canisters are provided by camp for all members. Bring your own stove attachment if you have one. Also check fuel levels before departure day";

const BASE_ITEMS: readonly PackingListItem[] = [
  {
    id: "item-1",
    category_id: "cat-1",
    name: "Socks",
    priority: "must",
    notes: null,
    sort_order: 1,
    status: "review",
    isCustom: false,
  },
  {
    id: "item-2",
    category_id: "cat-1",
    name: "Jacket",
    priority: "nice",
    notes: "Bring a warm one",
    sort_order: 2,
    status: "have",
    isCustom: false,
  },
  {
    id: "item-3",
    category_id: "cat-2",
    name: "Tent",
    priority: "must",
    notes: LONG_NOTE,
    sort_order: 1,
    status: "need",
    isCustom: false,
  },
];

type PackingItem = PackingListItem;

const makeItems = (overrides: Partial<PackingItem>[] = []) => {
  const items: PackingItem[] = [...BASE_ITEMS];
  for (const [i, override] of overrides.entries()) {
    if (i < items.length) {
      items[i] = { ...items[i], ...override } as PackingItem;
    } else {
      items.push(override as PackingItem);
    }
  }
  return items;
};

describe("PackingList notes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  it("does not render a notes line for items with null notes", () => {
    render(<PackingList categories={categories} items={makeItems()} actions={mockActions} />);

    // Socks has null notes — no notes line should appear for it
    const socksCard = screen.getByText("Socks").closest("[class*=border-l]");
    expect(socksCard).toBeInTheDocument();
    // The card should not contain a "-" or any notes content
    expect(socksCard?.textContent).not.toContain("-");
  });

  it("renders short notes inline without truncation or more link", () => {
    const items = makeItems([{}, {}, { notes: null }]);
    render(<PackingList categories={categories} items={items} actions={mockActions} />);

    expect(screen.getByText("Bring a warm one")).toBeInTheDocument();
    expect(screen.queryByText("more")).not.toBeInTheDocument();
  });

  it('truncates long notes with "more" link', () => {
    render(<PackingList categories={categories} items={makeItems()} actions={mockActions} />);

    const longNoteToggle = screen.getByRole("button", { name: "Show full note for Tent" });
    expect(longNoteToggle).toBeInTheDocument();
    const truncatedNote = screen.getByText(/Rental vehicle companies/i);
    expect(truncatedNote.closest("span")).toHaveClass("truncate");
  });

  it('clicking "more" expands the full note inside the item card', () => {
    render(<PackingList categories={categories} items={makeItems()} actions={mockActions} />);

    fireEvent.click(screen.getByRole("button", { name: "Show full note for Tent" }));

    const expandedDivs = screen.getAllByText(LONG_NOTE);
    const expandedDiv = expandedDivs.find((el) => el.closest("div[id]")?.id === "item-3-notes-expanded");
    expect(expandedDiv).toBeInTheDocument();
  });

  it("clicking the truncated note button collapses the expanded note", () => {
    render(<PackingList categories={categories} items={makeItems()} actions={mockActions} />);

    fireEvent.click(screen.getByRole("button", { name: "Show full note for Tent" }));
    expect(screen.getByText(LONG_NOTE)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Hide full note for Tent" }));

    // Full note text no longer in document — only the truncated version remains
    expect(screen.queryByText(LONG_NOTE)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show full note for Tent" })).toBeInTheDocument();
  });

  it("clicking a different note collapses the first and expands the new one", () => {
    const items = makeItems([
      {},
      {},
      {},
      {
        id: "item-4",
        category_id: "cat-2",
        name: "Stove",
        priority: "must",
        notes: OTHER_LONG_NOTE,
        sort_order: 2,
        status: "need",
        isCustom: false,
      },
    ]);
    render(<PackingList categories={categories} items={items} actions={mockActions} />);

    const expandButtons = screen.getAllByRole("button", { name: /Show full note for/i });
    expect(expandButtons).toHaveLength(2);

    fireEvent.click(expandButtons[0]);
    expect(screen.getByText(LONG_NOTE)).toBeInTheDocument();

    fireEvent.click(expandButtons[1]);

    expect(screen.getByText(OTHER_LONG_NOTE)).toBeInTheDocument();
    expect(screen.queryByText(LONG_NOTE)).not.toBeInTheDocument();
  });

  it("status change buttons still work with notes expansion", async () => {
    render(<PackingList categories={categories} items={makeItems()} actions={mockActions} />);

    fireEvent.click(screen.getByRole("button", { name: "Show full note for Tent" }));

    const packedButtons = screen.getAllByRole("button", { name: "Packed" });
    fireEvent.click(packedButtons[0]);

    await waitFor(() => {
      expect(mockActions.updateItemStatus).toHaveBeenCalledWith("item-1", "packed", false);
    });
  });

  it("renders a nope status option for each item", () => {
    render(<PackingList categories={categories} items={makeItems()} actions={mockActions} />);

    expect(screen.getAllByRole("button", { name: "Nope" })).toHaveLength(3);
  });

  it("collapses expanded note when status filter changes", () => {
    render(<PackingList categories={categories} items={makeItems()} actions={mockActions} />);

    fireEvent.click(screen.getByRole("button", { name: "Show full note for Tent" }));
    expect(screen.getByText(LONG_NOTE)).toBeInTheDocument();

    // Change filter — expanded note should collapse
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "need" } });

    expect(screen.queryByText(LONG_NOTE)).not.toBeInTheDocument();
  });
});
