import { describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/db", () => ({
  listPublicListings: vi.fn(async () => [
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
  ]),
}));

import { listPublicListings } from "@playa-os/db";

import { publicMarketplace } from "./marketplace";

describe("public marketplace endpoint", () => {
  it("lists active listings anonymously", async () => {
    const res = await publicMarketplace.request("/listings");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { listings: Array<{ id: string }> };
    expect(body.listings).toHaveLength(1);
    expect(body.listings[0].id).toBe("l1");
  });

  it("passes category, q, limit, and offset through to the query", async () => {
    await publicMarketplace.request("/listings?category=for_sale&q=bike&limit=10&offset=20");
    expect(vi.mocked(listPublicListings)).toHaveBeenCalledWith({
      category: "for_sale",
      query: "bike",
      limit: 10,
      offset: 20,
    });
  });
});
