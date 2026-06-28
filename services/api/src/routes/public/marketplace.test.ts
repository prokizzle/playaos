import { beforeEach, describe, expect, it, vi } from "vitest";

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
  createListing: vi.fn(async () => ({ id: "new-id" })),
  flagListing: vi.fn(async () => undefined),
  LISTING_FLAG_REASONS: ["spam", "prohibited", "other"],
}));

vi.mock("../../lib/public-account-auth", () => ({ getPublicAccount: vi.fn() }));

import { createListing, flagListing, listPublicListings } from "@playa-os/db";

import { getPublicAccount } from "../../lib/public-account-auth";
import { publicMarketplace } from "./marketplace";

const USER_ID = "22222222-2222-4222-8222-222222222222";
const LISTING_ID = "11111111-1111-4111-8111-111111111111";

function authed() {
  vi.mocked(getPublicAccount).mockResolvedValue({
    account: { supabaseUserId: USER_ID, email: "a@b.com" },
    error: null,
  });
}
function unauthed() {
  vi.mocked(getPublicAccount).mockResolvedValue({
    account: null,
    error: "Missing or invalid authorization header",
    status: 401,
  });
}

function post(path: string, body: unknown) {
  return publicMarketplace.request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer ey" },
    body: JSON.stringify(body),
  });
}

describe("public marketplace endpoint", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GET /listings lists active listings anonymously", async () => {
    const res = await publicMarketplace.request("/listings");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { listings: Array<{ id: string }> };
    expect(body.listings).toHaveLength(1);
  });

  it("GET passes category, q, limit, offset through", async () => {
    await publicMarketplace.request("/listings?category=for_sale&q=bike&limit=10&offset=20");
    expect(vi.mocked(listPublicListings)).toHaveBeenCalledWith({
      category: "for_sale",
      query: "bike",
      limit: 10,
      offset: 20,
    });
  });

  it("POST /listings creates a listing for a signed-in account (201)", async () => {
    authed();
    const res = await post("/listings", {
      category: "for_sale",
      title: "Bike",
      body: "Nice bike",
      replyEmail: "a@b.com",
    });
    expect(res.status).toBe(201);
    expect((await res.json()).id).toBe("new-id");
    expect(vi.mocked(createListing)).toHaveBeenCalledWith(
      { supabaseUserId: USER_ID },
      expect.objectContaining({ category: "for_sale", title: "Bike", replyEmail: "a@b.com" }),
    );
  });

  it("POST /listings 401 without auth", async () => {
    unauthed();
    const res = await post("/listings", { category: "for_sale", title: "x", body: "y", replyEmail: "a@b.com" });
    expect(res.status).toBe(401);
    expect(vi.mocked(createListing)).not.toHaveBeenCalled();
  });

  it("POST /listings 400 on invalid body", async () => {
    authed();
    const res = await post("/listings", { category: "nope", title: "", body: "y" });
    expect(res.status).toBe(400);
  });

  it("POST /listings/:id/flag flags a listing (201)", async () => {
    authed();
    const res = await post(`/listings/${LISTING_ID}/flag`, { reason: "spam" });
    expect(res.status).toBe(201);
    expect(vi.mocked(flagListing)).toHaveBeenCalledWith({ supabaseUserId: USER_ID }, LISTING_ID, "spam");
  });

  it("POST flag 400 on invalid reason", async () => {
    authed();
    const res = await post(`/listings/${LISTING_ID}/flag`, { reason: "bogus" });
    expect(res.status).toBe(400);
  });

  it("POST flag 400 on non-UUID listing id", async () => {
    authed();
    const res = await post("/listings/not-a-uuid/flag", { reason: "spam" });
    expect(res.status).toBe(400);
    expect(vi.mocked(flagListing)).not.toHaveBeenCalled();
  });

  it("POST flag 401 without auth", async () => {
    unauthed();
    const res = await post(`/listings/${LISTING_ID}/flag`, { reason: "spam" });
    expect(res.status).toBe(401);
    expect(vi.mocked(flagListing)).not.toHaveBeenCalled();
  });
});
