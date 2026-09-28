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
// attached serves both shapes. `mockOffset` is a spy so a test can make one
// browse attempt fail transiently (pooler checkout timeout, PLAYA-OS-15).
const mockOffset = vi.fn(() => Promise.resolve(mockRows));
const limitResult = Object.assign(Promise.resolve(ownerRows), {
  offset: () => mockOffset(),
});
// `orderBy()` is the terminal for getListingImages (awaited → imageRows) but an
// intermediate for listPublicListings (followed by `.limit()`), so it's a real
// Promise with `.limit` attached.
// Two listings; the first has two images (positions 1 then 2, in the
// (listingId, position) order the real ORDER BY emits) so the first-per-listing
// dedup is exercised — an impl that kept the LAST image would fail these tests.
const imageRows = [
  { listingId: "11111111-1111-4111-8111-111111111111", storagePath: "marketplace/u/a/first", position: 1 },
  { listingId: "11111111-1111-4111-8111-111111111111", storagePath: "marketplace/u/a/second", position: 2 },
  { listingId: "22222222-2222-4222-8222-222222222222", storagePath: "marketplace/u/b/first", position: 1 },
];
const orderByResult = Object.assign(Promise.resolve(imageRows), {
  limit: () => limitResult,
});
// Mutable flag count + update spy for the PLA-869 auto-hide path (mock-prefixed for vi.mock hoisting).
const mockAutoHideState = { flagCount: 0 };
const mockUpdateWhere = vi.fn(() => Promise.resolve(undefined));
const chain = {
  from: () => chain,
  innerJoin: () => chain,
  // `.where()` is chainable for the browse queries AND directly awaitable to a count row for
  // maybeAutoHideListing (PLA-869) — a hybrid promise that also carries the chain terminals.
  where: () =>
    Object.assign(Promise.resolve([{ count: mockAutoHideState.flagCount }]), {
      orderBy: () => orderByResult,
      limit: () => limitResult,
    }),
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
  dbAdmin: {
    select: () => chain,
    update: () => ({ set: () => ({ where: mockUpdateWhere }) }),
  },
  dbRls: { rls: (_token: unknown, fn: (tx: unknown) => unknown) => fn(mockTx) },
}));

import { drizzleWrappedPoolCheckoutTimeout } from "../pool-timeout.fixture";
import {
  AUTO_HIDE_FLAG_THRESHOLD,
  addListingImage,
  createListing,
  createListingReply,
  flagListing,
  getFirstImagesForListings,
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

  // The anonymous /marketplace page (marketing app) rendered a 500 when the
  // Supavisor pooler answered ECHECKOUTTIMEOUT on this read — Sentry
  // PLAYA-OS-15 (culprit `GET /marketplace`). The timeout clears within
  // milliseconds, so the browse should be waited out, not surfaced.
  it("waits out a transient pooler checkout timeout instead of failing the page", async () => {
    mockOffset.mockClear();
    mockOffset.mockRejectedValueOnce(drizzleWrappedPoolCheckoutTimeout());

    await expect(listPublicListings()).resolves.toEqual(mockRows);
    expect(mockOffset).toHaveBeenCalledTimes(2);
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
  it("projects every returned row to {storagePath, position}", async () => {
    const rows = await getListingImages("11111111-1111-4111-8111-111111111111");
    // The WHERE listingId / status='active' filter and ORDER BY position are
    // SQL-enforced (asserted by the query construction, not observable through
    // the static chain mock). What this function owns is the projection: it
    // returns each row it gets, mapped to {storagePath, position}. Assert the
    // count explicitly + exact mapped equality so a dropped/duplicated/reordered
    // row fails (don't rely on toMatchObject's array-length semantics).
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => ({ storagePath: r.storagePath, position: r.position }))).toEqual([
      { storagePath: "marketplace/u/a/first", position: 1 },
      { storagePath: "marketplace/u/a/second", position: 2 },
      { storagePath: "marketplace/u/b/first", position: 1 },
    ]);
  });
});

describe("getFirstImagesForListings", () => {
  it("maps each listing id to its first (lowest-position) image, across listings", async () => {
    const m = await getFirstImagesForListings([
      "11111111-1111-4111-8111-111111111111",
      "22222222-2222-4222-8222-222222222222",
    ]);
    expect(m.size).toBe(2);
    // position-1 wins over position-2 for the same listing
    expect(m.get("11111111-1111-4111-8111-111111111111")).toBe("marketplace/u/a/first");
    expect(m.get("22222222-2222-4222-8222-222222222222")).toBe("marketplace/u/b/first");
  });

  it("returns an empty map for no ids (no query)", async () => {
    const m = await getFirstImagesForListings([]);
    expect(m.size).toBe(0);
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
    mockAutoHideState.flagCount = 0;
    mockUpdateWhere.mockClear();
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
    expect(mockUpdateWhere).not.toHaveBeenCalled(); // count 0 → no auto-hide
  });

  it("auto-hides the listing once it reaches the flag threshold (PLA-869)", async () => {
    mockAutoHideState.flagCount = AUTO_HIDE_FLAG_THRESHOLD;
    mockUpdateWhere.mockClear();
    await flagListing(
      { supabaseUserId: "99999999-9999-4999-8999-999999999999" },
      "11111111-1111-4111-8111-111111111111",
      "spam",
    );
    expect(mockUpdateWhere).toHaveBeenCalledTimes(1); // status → hidden
  });

  it("does not auto-hide below the flag threshold", async () => {
    mockAutoHideState.flagCount = AUTO_HIDE_FLAG_THRESHOLD - 1;
    mockUpdateWhere.mockClear();
    await flagListing(
      { supabaseUserId: "99999999-9999-4999-8999-999999999999" },
      "11111111-1111-4111-8111-111111111111",
      "spam",
    );
    expect(mockUpdateWhere).not.toHaveBeenCalled();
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
