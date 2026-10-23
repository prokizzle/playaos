import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { BikeCatalogItem } from "@/lib/dustjunkie/bikes";
import { DUSTJUNKIE_WAIVER_CHECKBOXES, DUSTJUNKIE_WAIVER_TEXT } from "@/lib/dustjunkie/waiver";
import { ok } from "@/lib/errors/result";

import { DustjunkieCatalogSection } from "./dustjunkie-catalog-section";

// Render next/image as a plain <img> (repo convention) so the optimizer/runtime
// doesn't run in jsdom; strip Next-only props to avoid attribute warnings.
vi.mock("next/image", () => ({
  default: ({ src, alt, ...rest }: { src: string; alt: string; [key: string]: unknown }) => {
    const { fill: _fill, sizes: _sizes, priority: _priority, ...imgProps } = rest;
    return <img src={src} alt={alt} {...imgProps} />;
  },
}));

const catalogItem = (overrides: Partial<BikeCatalogItem> = {}): BikeCatalogItem => ({
  model: "Single Speed Cruiser",
  bikeType: "pedal_bike",
  price: 170,
  deposit: 50,
  total: 52,
  ready: 50,
  ...overrides,
});

const member = { firstName: "Cat", lastName: "Moreau" };
const actions = () => ({
  createMyBikeReservation: vi.fn().mockResolvedValue(ok({ requestId: "req_1", status: "pending" })),
});

describe("DustjunkieCatalogSection", () => {
  it("renders a card per model with image, price, deposit and a Request button", () => {
    render(
      <DustjunkieCatalogSection
        catalog={[
          catalogItem(),
          catalogItem({ model: "Classic Cruiser", bikeType: "ebike", price: 599.99, deposit: 300 }),
        ]}
        member={member}
        actions={actions()}
        waiverText={DUSTJUNKIE_WAIVER_TEXT}
        waiverCheckboxes={DUSTJUNKIE_WAIVER_CHECKBOXES}
      />,
    );
    expect(screen.getByText("Single Speed Cruiser")).toBeInTheDocument();
    expect(screen.getByText("Classic Cruiser")).toBeInTheDocument();
    // $599.99 also appears in the (in-DOM, closed) booking modal's total, so allow >1.
    expect(screen.getAllByText("$599.99").length).toBeGreaterThan(0);
    expect(screen.getByText("+ $300.00 deposit")).toBeInTheDocument();
    // Self-hosted images, one per model, labelled by model name. next/image
    // proxies the src through /_next/image, so assert the filename is present.
    expect(screen.getByRole("img", { name: "Single Speed Cruiser" }).getAttribute("src")).toContain(
      "pedal-standard.webp",
    );
    expect(screen.getByRole("img", { name: "Classic Cruiser" }).getAttribute("src")).toContain("ebike-standard.webp");
    expect(screen.getAllByRole("button", { name: /request this bike/i })).toHaveLength(2);
  });

  it("shows an empty state and an error state", () => {
    const { rerender } = render(
      <DustjunkieCatalogSection
        catalog={[]}
        member={member}
        actions={actions()}
        waiverText={DUSTJUNKIE_WAIVER_TEXT}
        waiverCheckboxes={DUSTJUNKIE_WAIVER_CHECKBOXES}
      />,
    );
    expect(screen.getByText(/No bookable bikes/i)).toBeInTheDocument();
    rerender(
      <DustjunkieCatalogSection
        catalog={[]}
        member={member}
        actions={actions()}
        waiverText={DUSTJUNKIE_WAIVER_TEXT}
        waiverCheckboxes={DUSTJUNKIE_WAIVER_CHECKBOXES}
        loadError
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(/Couldn't load the DustJunkie bike catalog/i);
  });

  it("renders sold-out options with disabled booking", () => {
    render(
      <DustjunkieCatalogSection
        catalog={[
          catalogItem({
            model: "Premium Playa Chopper",
            bikeType: "premium_chopper",
            price: 999,
            deposit: 600,
            ready: 0,
            total: 0,
          }),
        ]}
        member={member}
        actions={actions()}
        waiverText={DUSTJUNKIE_WAIVER_TEXT}
        waiverCheckboxes={DUSTJUNKIE_WAIVER_CHECKBOXES}
      />,
    );

    expect(screen.getAllByText(/sold out/i).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /sold out/i })).toBeDisabled();
  });
});
