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

  it("renders a decorative thumbnail when provided", () => {
    const { container } = render(<MarketplaceListingCard listing={base} thumbnailUrl="https://signed/thumb" />);
    const img = container.querySelector("img");
    expect(img).toHaveAttribute("src", "https://signed/thumb");
    // Decorative (alt="") — the title heading already names the listing.
    expect(img).toHaveAttribute("alt", "");
  });

  it("omits the thumbnail when none is provided", () => {
    const { container } = render(<MarketplaceListingCard listing={base} />);
    expect(container.querySelector("img")).toBeNull();
  });
});
