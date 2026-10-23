import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { BinsSection } from "./bins-section";

const bins = [
  { id: "bin-1", name: "Blue Suitcase", transport_type: "carrying", sort_order: 0, itemCount: 3 },
  { id: "bin-2", name: "Shipping Box", transport_type: "shipping", sort_order: 1, itemCount: 0 },
];

describe("BinsSection", () => {
  it("renders bin cards and create button", () => {
    render(
      <BinsSection
        bins={bins}
        isPending={false}
        showCreateForm={false}
        onShowCreateForm={vi.fn()}
        onCancelCreate={vi.fn()}
        onCreateBin={vi.fn()}
        onDeleteBin={vi.fn()}
      />,
    );

    expect(screen.getByText("My Bins")).toBeInTheDocument();
    expect(screen.getByText("Create Bin")).toBeInTheDocument();
    expect(screen.getByText("Blue Suitcase")).toBeInTheDocument();
  });

  it("shows create form when showCreateForm is true", () => {
    render(
      <BinsSection
        bins={bins}
        isPending={false}
        showCreateForm={true}
        onShowCreateForm={vi.fn()}
        onCancelCreate={vi.fn()}
        onCreateBin={vi.fn()}
        onDeleteBin={vi.fn()}
      />,
    );

    expect(screen.getByPlaceholderText("Bin name *")).toBeInTheDocument();
  });

  it("calls onShowCreateForm when create button clicked", () => {
    const onShowCreateForm = vi.fn();
    render(
      <BinsSection
        bins={bins}
        isPending={false}
        showCreateForm={false}
        onShowCreateForm={onShowCreateForm}
        onCancelCreate={vi.fn()}
        onCreateBin={vi.fn()}
        onDeleteBin={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByText("Create Bin"));
    expect(onShowCreateForm).toHaveBeenCalledOnce();
  });
});
