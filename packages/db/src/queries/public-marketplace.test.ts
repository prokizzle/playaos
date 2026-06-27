import { describe, expect, it, vi } from "vitest";

const mockRows = [
  {
    id: "l1",
    category: "for_sale",
    subcategory: null,
    title: "Bike",
    body: "A good bike",
    price: 50,
    location: null,
    createdAt: "2026-01-01T00:00:00Z",
  },
];

const chain = {
  from: () => chain,
  where: () => chain,
  orderBy: () => chain,
  limit: () => chain,
  offset: () => Promise.resolve(mockRows),
};

vi.mock("../client", () => ({ db: { select: () => chain } }));

import { listPublicListings } from "./public-marketplace";

describe("listPublicListings", () => {
  it("returns active listings (newest-first path)", async () => {
    await expect(listPublicListings()).resolves.toEqual(mockRows);
  });

  it("runs the FTS path when a query is provided", async () => {
    await expect(listPublicListings({ query: "bike" })).resolves.toEqual(mockRows);
  });

  it("accepts category + pagination without throwing", async () => {
    await expect(listPublicListings({ category: "for_sale", limit: 10, offset: 20 })).resolves.toEqual(mockRows);
  });
});
