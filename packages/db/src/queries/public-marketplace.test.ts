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

// Superset row so the shared `.limit()` mock serves getListingOwnerId (userId)
// and getListingReplyTarget (replyEmail/title/status) alike.
const ownerRows = [
  { userId: "44444444-4444-4444-8444-444444444444", replyEmail: "seller@example.com", title: "Bike", status: "active" },
];
// `limit()` is the terminal for getListingOwnerId (awaited directly → ownerRows)
// but an intermediate for listPublicListings (followed by `.offset()` → rows).
// A real Promise (so `await` works without a hand-rolled `then`) with `.offset`
// attached serves both shapes.
const limitResult = Object.assign(Promise.resolve(ownerRows), {
  offset: () => Promise.resolve(mockRows),
});
// `orderBy()` is the terminal for getListingImages (awaited → imageRows) but an
// intermediate for listPublicListings (followed by `.limit()`), so it's a real
// Promise with `.limit` attached.
const imageRows = [{ storagePath: "marketplace/u/l/x", position: 1 }];
const orderByResult = Object.assign(Promise.resolve(imageRows), {
  limit: () => limitResult,
});
const chain = {
  from: () => chain,
  innerJoin: () => chain,
  where: () => chain,
  orderBy: () => orderByResult,
  limit: () => limitResult,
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

import {
  addListingImage,
  createListing,
  createListingReply,
  flagListing,
  getListingImages,
  getListingOwnerId,
  getListingReplyTarget,
  getPublicListingById,
  listPublicListings,
} from "./public-marketplace";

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

describe("getPublicListingById", () => {
  it("returns the active listing row when found", async () => {
    await expect(getPublicListingById("11111111-1111-4111-8111-111111111111")).resolves.toMatchObject({
      title: "Bike",
    });
  });
});

describe("getListingImages", () => {
  it("returns the listing's image storage paths ordered by position", async () => {
    await expect(getListingImages("11111111-1111-4111-8111-111111111111")).resolves.toEqual([
      { storagePath: "marketplace/u/l/x", position: 1 },
    ]);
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

describe("getListingOwnerId", () => {
  it("returns the listing owner's user id", async () => {
    await expect(getListingOwnerId("11111111-1111-4111-8111-111111111111")).resolves.toBe(
      "44444444-4444-4444-8444-444444444444",
    );
  });
});

describe("addListingImage", () => {
  it("inserts an image row for the listing", async () => {
    insertValues.length = 0;
    const result = await addListingImage(
      { supabaseUserId: "99999999-9999-4999-8999-999999999999" },
      {
        listingId: "11111111-1111-4111-8111-111111111111",
        storagePath: "marketplace/99999999-9999-4999-8999-999999999999/11111111-1111-4111-8111-111111111111/abc",
        position: 1,
      },
    );
    expect(result).toEqual({ id: "new-id" });
    expect(insertValues[0]).toMatchObject({
      listingId: "11111111-1111-4111-8111-111111111111",
      storagePath: "marketplace/99999999-9999-4999-8999-999999999999/11111111-1111-4111-8111-111111111111/abc",
      position: 1,
    });
  });
});

describe("getListingReplyTarget", () => {
  it("returns the listing's reply target (email/title/status)", async () => {
    await expect(getListingReplyTarget("11111111-1111-4111-8111-111111111111")).resolves.toMatchObject({
      replyEmail: "seller@example.com",
      title: "Bike",
      status: "active",
    });
  });
});

describe("createListingReply", () => {
  it("records a reply bound to the replier (from_user_id)", async () => {
    insertValues.length = 0;
    const result = await createListingReply(
      { supabaseUserId: "99999999-9999-4999-8999-999999999999" },
      "11111111-1111-4111-8111-111111111111",
    );
    expect(result).toEqual({ id: "new-id" });
    expect(insertValues[0]).toMatchObject({
      listingId: "11111111-1111-4111-8111-111111111111",
      fromUserId: "99999999-9999-4999-8999-999999999999",
    });
  });
});
