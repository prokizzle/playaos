import type { PublicListing } from "@playa-os/db";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MarketplaceListingCard } from "./listing-card";

const base: PublicListing = {
  id: "l1",
  category: "for_sale",
  subcategory: null,
  title: "Steel bike",
  body: "A solid playa bike, lightly mooped.",
  price: 50,
  location: "6:00 & Esplanade",
  createdAt: "2026-01-01T00:00:00Z",
};

describe("MarketplaceListingCard", () => {
  it("renders title, price, category label, and location", () => {
    render(<MarketplaceListingCard listing={base} />);
    expect(screen.getByText("Steel bike")).toBeInTheDocument();
    expect(screen.getByText("$50")).toBeInTheDocument();
    expect(screen.getByText("For Sale")).toBeInTheDocument();
    expect(screen.getByText(/6:00 & Esplanade/)).toBeInTheDocument();
    expect(screen.getByRole("link")).toHaveAttribute("href", "/marketplace/l1");
  });

  it("omits the price badge when price is null (e.g. free / wanted)", () => {
    render(<MarketplaceListingCard listing={{ ...base, price: null }} />);
    expect(screen.queryByText(/\$/)).toBeNull();
  });
});
