import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { BinDetailActions } from "./bin-detail";
import { BinDetail } from "./bin-detail";

const mockPush = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

const mockActions: BinDetailActions = {
  updateBin: vi.fn().mockResolvedValue({ success: true }),
  deleteBin: vi.fn().mockResolvedValue({ success: true }),
  assignItemToBin: vi.fn().mockResolvedValue({ success: true }),
  removeItemFromBin: vi.fn().mockResolvedValue({ success: true }),
};

const bin = { id: "bin-1", name: "Blue Suitcase", transport_type: "carrying" };

const assignedItems = [
  { id: "item-1", name: "Socks", priority: "must", isCustom: false },
  { id: "item-2", name: "Jacket", priority: "nice", isCustom: false },
];

const unassignedItems = [
  { id: "item-3", name: "Tent", priority: "must", isCustom: false },
  { id: "item-4", name: "Lantern", priority: "optional", isCustom: true },
];

describe("BinDetail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders assigned items with priority badges", () => {
    render(
      <BinDetail bin={bin} assignedItems={assignedItems} unassignedItems={unassignedItems} actions={mockActions} />,
    );

    expect(screen.getByText("Socks")).toBeInTheDocument();
    expect(screen.getByText("Jacket")).toBeInTheDocument();
    expect(screen.getByText("Must")).toBeInTheDocument();
    expect(screen.getByText("Nice")).toBeInTheDocument();
  });

  it("renders transport type badge", () => {
    render(
      <BinDetail bin={bin} assignedItems={assignedItems} unassignedItems={unassignedItems} actions={mockActions} />,
    );

    expect(screen.getByText("Carrying")).toBeInTheDocument();
  });

  it("shows item count", () => {
    render(
      <BinDetail bin={bin} assignedItems={assignedItems} unassignedItems={unassignedItems} actions={mockActions} />,
    );

    expect(screen.getByText("2 items")).toBeInTheDocument();
  });

  it("shows empty state when bin has no items", () => {
    render(<BinDetail bin={bin} assignedItems={[]} unassignedItems={unassignedItems} actions={mockActions} />);

    expect(screen.getByText("No items in this bin yet. Add items to get started.")).toBeInTheDocument();
  });

  it("shows add items button when unassigned items exist", () => {
    render(
      <BinDetail bin={bin} assignedItems={assignedItems} unassignedItems={unassignedItems} actions={mockActions} />,
    );

    expect(screen.getByText("Add Items")).toBeInTheDocument();
  });

  it("disables add items button when no unassigned items", () => {
    render(<BinDetail bin={bin} assignedItems={assignedItems} unassignedItems={[]} actions={mockActions} />);

    expect(screen.getByText("Add Items")).toBeDisabled();
  });

  it("shows delete bin button", () => {
    render(
      <BinDetail bin={bin} assignedItems={assignedItems} unassignedItems={unassignedItems} actions={mockActions} />,
    );

    expect(screen.getByText("Delete Bin")).toBeInTheDocument();
  });
});
