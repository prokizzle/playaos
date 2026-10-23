import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { BinDetailHeader } from "./bin-detail-header";

describe("BinDetailHeader", () => {
  it("renders transport badge and item count", () => {
    render(<BinDetailHeader transportType="carrying" assignedItemCount={2} isPending={false} onDelete={vi.fn()} />);

    expect(screen.getByText("Carrying")).toBeInTheDocument();
    expect(screen.getByText("2 items")).toBeInTheDocument();
  });

  it("calls onDelete when delete button clicked", () => {
    const onDelete = vi.fn();
    render(<BinDetailHeader transportType="shipping" assignedItemCount={0} isPending={false} onDelete={onDelete} />);

    fireEvent.click(screen.getByText("Delete Bin"));
    expect(onDelete).toHaveBeenCalledOnce();
  });

  it("disables delete button when pending", () => {
    render(<BinDetailHeader transportType="carrying" assignedItemCount={1} isPending={true} onDelete={vi.fn()} />);

    expect(screen.getByText("Delete Bin")).toBeDisabled();
  });
});
