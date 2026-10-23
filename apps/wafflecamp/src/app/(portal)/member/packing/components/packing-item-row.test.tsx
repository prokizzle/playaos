import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { PackingItemRow } from "./packing-item-row";

const LONG_NOTE =
  "Rental vehicle companies have limitations around Burning Man & the ones that allow it get booked up very early in the spring so plan ahead of renting";

describe("PackingItemRow", () => {
  it("renders short notes inline", () => {
    render(
      <PackingItemRow
        item={{
          id: "item-1",
          category_id: "cat-1",
          name: "Jacket",
          priority: "nice",
          notes: "Bring a warm one",
          sort_order: 1,
          status: "have",
          isCustom: false,
        }}
        isExpanded={false}
        isPending={false}
        onToggleNote={vi.fn()}
        onStatusChange={vi.fn()}
        onDeleteCustomItem={vi.fn()}
      />,
    );

    expect(screen.getByText("Bring a warm one")).toBeInTheDocument();
    expect(screen.queryByText("more")).not.toBeInTheDocument();
  });

  it("truncates long notes and expands on click", () => {
    const onToggleNote = vi.fn();

    render(
      <PackingItemRow
        item={{
          id: "item-3",
          category_id: "cat-2",
          name: "Tent",
          priority: "must",
          notes: LONG_NOTE,
          sort_order: 1,
          status: "need",
          isCustom: false,
        }}
        isExpanded={false}
        isPending={false}
        onToggleNote={onToggleNote}
        onStatusChange={vi.fn()}
        onDeleteCustomItem={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Show full note for Tent" }));
    expect(onToggleNote).toHaveBeenCalledWith("item-3");
  });

  it("calls onStatusChange when a status button is clicked", () => {
    const onStatusChange = vi.fn();

    render(
      <PackingItemRow
        item={{
          id: "item-1",
          category_id: "cat-1",
          name: "Socks",
          priority: "must",
          notes: null,
          sort_order: 1,
          status: "review",
          isCustom: false,
        }}
        isExpanded={false}
        isPending={false}
        onToggleNote={vi.fn()}
        onStatusChange={onStatusChange}
        onDeleteCustomItem={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Packed" }));
    expect(onStatusChange).toHaveBeenCalledWith("item-1", "packed", false);
  });
});

it("disables Review mutations when backend does not support them", () => {
  render(
    <PackingItemRow
      item={{
        id: "item-1",
        category_id: "cat-1",
        name: "Tent",
        priority: null,
        notes: null,
        sort_order: 1,
        status: "review",
        isCustom: false,
      }}
      canSetReview={false}
      isExpanded={false}
      isPending={false}
      onToggleNote={vi.fn()}
      onStatusChange={vi.fn()}
      onDeleteCustomItem={vi.fn()}
    />,
  );
  expect(screen.getByRole("button", { name: "Review" })).toBeDisabled();
});
