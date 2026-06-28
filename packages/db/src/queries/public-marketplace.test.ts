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

const insertValues: unknown[] = [];
const insertChain = {
  values: (v: unknown) => {
    insertValues.push(v);
    return insertChain;
  },
  returning: () => Promise.resolve([{ id: "new-id" }]),
  onConflictDoNothing: () => Promise.resolve(undefined),
};
const mockTx = { insert: () => insertChain };

vi.mock("../client", () => ({
  db: { select: () => chain },
  dbRls: { rls: (_token: unknown, fn: (tx: unknown) => unknown) => fn(mockTx) },
}));

import { createListing, flagListing, listPublicListings } from "./public-marketplace";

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

describe("createListing", () => {
  it("inserts with the owner bound to the JWT sub and returns the id", async () => {
    insertValues.length = 0;
    const result = await createListing(
      { supabaseUserId: "99999999-9999-4999-8999-999999999999" },
      { category: "for_sale", title: "Bike", body: "Nice bike", replyEmail: "a@b.com" },
    );
    expect(result).toEqual({ id: "new-id" });
    expect(insertValues[0]).toMatchObject({
      userId: "99999999-9999-4999-8999-999999999999",
      category: "for_sale",
      replyEmail: "a@b.com",
    });
  });
});

describe("flagListing", () => {
  it("inserts a flag bound to the flagger (upsert no-op on repeat)", async () => {
    insertValues.length = 0;
    await flagListing(
      { supabaseUserId: "99999999-9999-4999-8999-999999999999" },
      "11111111-1111-4111-8111-111111111111",
      "spam",
    );
    expect(insertValues[0]).toMatchObject({
      listingId: "11111111-1111-4111-8111-111111111111",
      userId: "99999999-9999-4999-8999-999999999999",
      reason: "spam",
    });
  });
});
