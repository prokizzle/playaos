import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PackOrganizerListActions } from "./pack-organizer-list";
import { PackOrganizerList } from "./pack-organizer-list";

const mockActions: PackOrganizerListActions = {
  createBin: vi.fn().mockResolvedValue({ success: true }),
  updateBin: vi.fn().mockResolvedValue({ success: true }),
  deleteBin: vi.fn().mockResolvedValue({ success: true }),
  assignItemToBin: vi.fn().mockResolvedValue({ success: true }),
};

const bins = [
  { id: "bin-1", name: "Blue Suitcase", transport_type: "carrying", sort_order: 0, itemCount: 3 },
  { id: "bin-2", name: "Shipping Box", transport_type: "shipping", sort_order: 1, itemCount: 0 },
];

const unassignedItems = [
  { id: "item-1", name: "Socks", priority: "must", isCustom: false },
  { id: "item-2", name: "Jacket", priority: "nice", isCustom: false },
  { id: "item-3", name: "Lantern", priority: "optional", isCustom: true },
];

describe("PackOrganizerList", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders progress bar with assigned/total count", () => {
    render(
      <PackOrganizerList
        bins={bins}
        unassignedItems={unassignedItems}
        totalPackableItems={6}
        assignedCount={3}
        actions={mockActions}
      />,
    );

    expect(screen.getByText("3 of 6 items assigned to a bin")).toBeInTheDocument();
  });

  it("renders unassigned items with priority badges", () => {
    render(
      <PackOrganizerList
        bins={bins}
        unassignedItems={unassignedItems}
        totalPackableItems={6}
        assignedCount={3}
        actions={mockActions}
      />,
    );

    expect(screen.getByText("Socks")).toBeInTheDocument();
    expect(screen.getByText("Jacket")).toBeInTheDocument();
    expect(screen.getByText("Lantern")).toBeInTheDocument();
    expect(screen.getAllByText("Must")).toHaveLength(1);
  });

  it("renders bin cards with names and transport badges", () => {
    render(
      <PackOrganizerList
        bins={bins}
        unassignedItems={unassignedItems}
        totalPackableItems={6}
        assignedCount={3}
        actions={mockActions}
      />,
    );

    expect(screen.getByText("Blue Suitcase")).toBeInTheDocument();
    expect(screen.getByText("Shipping Box")).toBeInTheDocument();
    expect(screen.getByText("Carrying")).toBeInTheDocument();
    expect(screen.getByText("Shipping")).toBeInTheDocument();
  });

  it("shows bin item counts", () => {
    render(
      <PackOrganizerList
        bins={bins}
        unassignedItems={unassignedItems}
        totalPackableItems={6}
        assignedCount={3}
        actions={mockActions}
      />,
    );

    expect(screen.getByText("3 items")).toBeInTheDocument();
    expect(screen.getByText("0 items")).toBeInTheDocument();
  });

  it("shows empty state when no bins exist", () => {
    render(
      <PackOrganizerList
        bins={[]}
        unassignedItems={unassignedItems}
        totalPackableItems={3}
        assignedCount={0}
        actions={mockActions}
      />,
    );

    expect(screen.getByText("Create your first bin to start organizing")).toBeInTheDocument();
  });

  it("shows all items assigned when unassigned is empty", () => {
    render(
      <PackOrganizerList
        bins={bins}
        unassignedItems={[]}
        totalPackableItems={3}
        assignedCount={3}
        actions={mockActions}
      />,
    );

    expect(screen.getByText("All items assigned to bins!")).toBeInTheDocument();
  });

  it("shows create bin form on button click", () => {
    render(
      <PackOrganizerList
        bins={bins}
        unassignedItems={unassignedItems}
        totalPackableItems={6}
        assignedCount={3}
        actions={mockActions}
      />,
    );

    fireEvent.click(screen.getByText("Create Bin"));

    expect(screen.getByPlaceholderText("Bin name *")).toBeInTheDocument();
  });

  it("shows assign button on unassigned items when bins exist", () => {
    render(
      <PackOrganizerList
        bins={bins}
        unassignedItems={unassignedItems}
        totalPackableItems={6}
        assignedCount={3}
        actions={mockActions}
      />,
    );

    expect(screen.getAllByText("Assign")).toHaveLength(3);
  });

  it("wraps unassigned items in fixed-height scrollable container", () => {
    render(
      <PackOrganizerList
        bins={bins}
        unassignedItems={unassignedItems}
        totalPackableItems={6}
        assignedCount={3}
        actions={mockActions}
      />,
    );

    const list = screen.getByText("Socks").closest("ul");
    expect(list).not.toBeNull();
    const scrollWrapper = list?.parentElement;
    expect(scrollWrapper).not.toBeNull();
    expect(scrollWrapper?.className).toContain("overflow-y-auto");
    expect(scrollWrapper?.className).toContain("max-h-[480px]");
  });

  it("does not render scroll wrapper when unassigned list empty", () => {
    const { container } = render(
      <PackOrganizerList
        bins={bins}
        unassignedItems={[]}
        totalPackableItems={3}
        assignedCount={3}
        actions={mockActions}
      />,
    );

    expect(container.querySelector(".overflow-y-auto")).toBeNull();
    expect(screen.getByText("All items assigned to bins!")).toBeInTheDocument();
  });
});
