import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { BinCardsGrid } from "./bin-cards-grid";

describe("BinCardsGrid", () => {
  it("renders bin cards with transport and item count", () => {
    render(
      <BinCardsGrid
        bins={[
          { id: "bin-1", name: "Blue Suitcase", transport_type: "carrying", sort_order: 0, itemCount: 3 },
          { id: "bin-2", name: "Shipping Box", transport_type: "shipping", sort_order: 1, itemCount: 0 },
        ]}
        isPending={false}
        onDeleteBin={vi.fn()}
      />,
    );

    expect(screen.getByText("Blue Suitcase")).toBeInTheDocument();
    expect(screen.getByText("Carrying")).toBeInTheDocument();
    expect(screen.getByText("3 items")).toBeInTheDocument();
    expect(screen.getByText("0 items")).toBeInTheDocument();
  });

  it("shows empty state when no bins", () => {
    render(<BinCardsGrid bins={[]} isPending={false} onDeleteBin={vi.fn()} />);
    expect(screen.getByText("Create your first bin to start organizing")).toBeInTheDocument();
  });
});
